import Foundation
import Network

typealias JSON = [String: Any]
struct Request {
    let path: String
    let headers: [String:String]
    let body: Data
    let local: Bool
    var json: JSON { (try? JSONSerialization.jsonObject(with: body)) as? JSON ?? [:] }
}
struct Response {
    var status: Int = 200
    var type = "application/json"
    var bytes: Data
    static func json(_ data: JSON) -> Response {
        Response(bytes: (try? JSONSerialization.data(withJSONObject: data)) ?? Data())
    }
    static func error(_ code: Int, _ message: String) -> Response {
        Response(status: code, bytes: json(["error":message]).bytes)
    }
}

// One request per connection. All party mutations run on this serial queue.
final class LocalHTTP {
    private let queue = DispatchQueue(label: "Sync.local", qos: .userInitiated)
    private let listener: NWListener
    private var connections = [ObjectIdentifier: NWConnection]()
    private let party: Party
    private lazy var timer = DispatchSource.makeTimerSource(queue: queue)

    init(web: URL) throws {
        party = Party(web: web)
        listener = try NWListener(using: .tcp, on: .any)
    }

    func start(_ completion: @escaping (Result<URL,Error>) -> Void) {
        listener.stateUpdateHandler = { [weak self] state in
            guard let self else { return }
            switch state {
            case .ready:
                guard let port = self.listener.port else { return }
                self.party.port = Int(port.rawValue)
                completion(.success(self.party.hostURL))
            case .failed(let error): completion(.failure(error))
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            guard let self, self.connections.count < 96 else { connection.cancel(); return }
            let id = ObjectIdentifier(connection)
            self.connections[id] = connection
            connection.stateUpdateHandler = { [weak self] state in
                switch state {
                case .failed, .cancelled: self?.connections.removeValue(forKey:id)
                default: break
                }
            }
            connection.start(queue: self.queue)
            self.queue.asyncAfter(deadline:.now()+30) { [weak connection] in connection?.cancel() }
            self.receive(connection, Input())
        }
        timer.schedule(deadline:.now(),repeating:.milliseconds(200))
        timer.setEventHandler { [weak self] in self?.party.tick() }
        timer.resume()
        listener.start(queue: queue)
    }

    // Keep a single buffer across callbacks even for multi-megabyte uploads.
    private final class Input { var bytes = Data() }
    private func receive(_ connection: NWConnection, _ input: Input) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] chunk,_,finished,error in
            guard let self, error == nil, let chunk else { connection.cancel(); return }
            input.bytes.append(chunk)
            let buffer = input.bytes
            let respond: (Response) -> Void = { response in
                let header = [
                    "HTTP/1.1 \(response.status) \(response.status == 200 ? "OK" : "Error")",
                    "Content-Length: \(response.bytes.count)", "Content-Type: \(response.type)",
                    "X-Content-Type-Options: nosniff", "Referrer-Policy: no-referrer",
                    "Content-Security-Policy: default-src 'self'; frame-src https://open.spotify.com https://embed.music.apple.com; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
                    "Cache-Control: no-store", "Connection: close", "", ""
                ].joined(separator:"\r\n")
                connection.batch {
                    connection.send(content:Data(header.utf8), completion:.idempotent)
                    connection.send(content:response.bytes, completion:.contentProcessed { _ in
                        connection.cancel()
                    })
                }
            }
            let bad = Response.error(400,"Invalid request.")
            guard let split = buffer.range(of: Data("\r\n\r\n".utf8)) else {
                if finished || buffer.count > 16384 { return respond(bad) }
                return self.receive(connection,input)
            }
            guard split.lowerBound <= 16384 else { return respond(bad) }
            let lines = String(decoding:buffer[..<split.lowerBound],as:UTF8.self).components(separatedBy:"\r\n")
            let first = lines[0].split(separator:" ")
            guard first.count == 3, ["GET","POST"].contains(first[0]) else { return respond(bad) }
            let path = String(first[1])
            var headers = [String:String]()
            for line in lines.dropFirst() {
                if let colon = line.firstIndex(of:":") {
                    headers[line[..<colon].lowercased()] = line[line.index(after:colon)...].trimmingCharacters(in:.whitespaces)
                }
            }
            let loopback: Bool
            if case let .hostPort(host,_) = connection.endpoint {
                switch host {
                case .ipv4(let ip): loopback = ip == .loopback
                case .ipv6(let ip): loopback = ip == .loopback || ip.asIPv4 == .loopback
                default: loopback = false
                }
            } else { loopback = false }
            let local = loopback && headers["x-sync"] == self.party.secret
            guard let length = Int(headers["content-length"] ?? "0"), length >= 0,
                  length <= (local && path == "/upload" ? 25*1024*1024 : (local && path == "/packet" ? 16400 : 16384)),
                  headers["transfer-encoding"] == nil else { return respond(.error(413,"File too large.")) }
            if buffer.count - split.upperBound < length {
                if finished { return respond(bad) }
                return self.receive(connection,input)
            }
            guard (first[0] == "POST") == (path == "/upload" || path == "/api" || path == "/packet") else { return respond(bad) }
            let request = Request(path:path, headers:headers, body:Data(buffer[split.upperBound...].prefix(length)), local:local)
            self.party.handle(request, reply:respond)
        }
    }
}

import Foundation
import CoreImage
import CoreGraphics

private func milliseconds() -> Double { ProcessInfo.processInfo.systemUptime * 1000 }

private func addresses() -> [String] {
    var head: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&head) == 0 else { return [] }
    defer { freeifaddrs(head) }
    var entries: [(String,String)] = []
    var current = head
    while let link = current?.pointee {
        current = link.ifa_next
        let name = String(cString:link.ifa_name)
        guard let address = link.ifa_addr, address.pointee.sa_family == AF_INET,
              name.hasPrefix("en") || name.hasPrefix("bridge") || name.hasPrefix("ap") else { continue }
        var host = [CChar](repeating:0,count:Int(NI_MAXHOST))
        if getnameinfo(address,socklen_t(address.pointee.sa_len),&host,socklen_t(host.count),nil,0,NI_NUMERICHOST) == 0 {
            entries.append((name,String(cString:host)))
        }
    }
    return entries.sorted { $0.0 < $1.0 }.map { $0.1 }
}

private struct Member {
    let name: String
    var lastSeen = milliseconds()
    var ready = false
}
private struct Poll {
    let start = milliseconds()
    let id: String
    let reply: (Response) -> Void
}
final class Party {
    let web: URL
    var port = 0
    let secret = UUID().uuidString
    var hostURL: URL { URL(string:"http://127.0.0.1:\(port)/#host=\(secret)")! }
    private var code = ""
    private var guests = [String:Member]()
    private var host = Member(name:"Host")
    private var version = 0
    private var track = UUID().uuidString
    private var demo = "tide"
    private var title = "High Tide"
    private var audio = Data()
    // Bounded, timestamped PCM history for live listeners. Never retain video.
    private var packets = [(seq:Int, data:Data)]()
    private var calibrationAt = 0.0
    private var calibrationIDs = [String]()
    private var corrections = [Double]()
    private var lastPacket = 0.0
    private var duration = 0.0
    private var playing = false
    private var at = 0.0
    private var offset = 0.0
    private var polls = [String:Poll]()
    private var links: [String] {
        let ips = addresses()
        return (ips.isEmpty ? ["127.0.0.1"] : ips).map { "http://\($0):\(port)/#join=\(code)" }
    }
    init(web: URL) { self.web = web }

    private func snapshot(_ id: String) -> Response {
        guard !code.isEmpty, id == secret || guests[id] != nil else {
            return .error(410,"This party has ended.")
        }
        let people: [JSON] = ([host] + guests.sorted { $0.key < $1.key }.map { $0.value }).map {
            ["name":$0.name,"ready":$0.ready]
        }
        var state: JSON = ["version":version,"members":people,"track":track,"demo":demo,
                           "title":title,"playing":playing,"at":at,"offset":offset,"duration":duration]
        if let slot = calibrationIDs.firstIndex(of:id) {
            state["calibration"] = ["at":calibrationAt,"slot":slot,"count":calibrationIDs.count] as JSON
            if corrections.indices.contains(slot) { state["correction"] = corrections[slot] }
        }
        if id == secret { state["links"] = links }
        return .json(state)
    }
    private func changed() {
        version += 1
        let waiting = polls
        polls.removeAll()
        for (id,poll) in waiting { poll.reply(snapshot(id)) }
    }
    private func end() {
        code = ""
        guests.removeAll()
        packets.removeAll()
        audio = Data()
        playing = false
        changed()
    }
    func tick() {
        let now = milliseconds()
        if !code.isEmpty && now-host.lastSeen > 90000 { end() }
        if demo == "live" && !code.isEmpty && now-lastPacket > 15000 {
            select("High Tide","tide",0)
            changed()
        }
        let count = guests.count
        guests = guests.filter { now-$0.value.lastSeen < 18000 }
        if playing && now >= at + (duration-offset)*1000 {
            playing = false
            offset = 0
            changed()
        } else if count != guests.count { changed() }
        for (key,poll) in polls where now-poll.start > 3000 {
            polls.removeValue(forKey:key)
            poll.reply(snapshot(key))
        }
    }
    private func select(_ name:String, _ source:String, _ length:Double) {
        packets.removeAll()
        calibrationIDs.removeAll()
        corrections.removeAll()
        title = name
        demo = source
        track = UUID().uuidString
        duration = length
        playing = false
        offset = 0
        at = 0
        host.ready = false
        for key in guests.keys { guests[key]?.ready = false }
        if !source.isEmpty { audio = Data() }
    }

    func handle(_ req: Request, reply: @escaping (Response)->Void) {
        let id = req.headers["x-sync"] ?? ""
        let invalid = Response.error(400,"Check the request and try again.")
        let denied = Response.error(403,"Only the host can do that.")
        let missing = Response.error(410,"Party unavailable. Scan a new invite from the host.")
        let assets = ["/":"text/html; charset=utf-8","/app.js":"text/javascript","/style.css":"text/css",
                      "/live.js":"text/javascript","/pcm.js":"text/javascript","/sound.js":"text/javascript","/art.js":"text/javascript","/icon.png":"image/png"]
        if let type = assets[req.path], let bytes = try? Data(contentsOf:web.appendingPathComponent(req.path == "/" ? "index.html" : String(req.path.dropFirst()))) {
            return reply(Response(type:type,bytes:bytes))
        }
        if req.path == "/time" { return reply(.json(["now":milliseconds()])) }
        let args = req.jsonIfAPI
        let action = args["action"] as? String ?? ""
        let name = String(((args["name"] as? String) ?? "").trimmingCharacters(in:.whitespacesAndNewlines).prefix(24))
        if action == "create" && req.local {
            end()
            code = UUID().uuidString.replacingOccurrences(of:"-",with:"").lowercased()
            host = Member(name:name.isEmpty ? "Host" : name)
            select("High Tide","tide",0)
            changed()
            return reply(snapshot(id))
        }
        guard !code.isEmpty else { return reply(missing) }
        if action == "join", args["code"] as? String == code {
            guard guests.count < 48 else { return reply(.error(409,"This host is at capacity.")) }
            let key = UUID().uuidString
            guests[key] = Member(name:name.isEmpty ? "Speaker \(guests.count + 2)" : name)
            changed()
            return reply(.json(["key":key]))
        }
        guard req.local || guests[id] != nil else { return reply(missing) }
        if req.local { host.lastSeen = milliseconds() } else { guests[id]?.lastSeen = milliseconds() }
        if req.path == "/packet" || req.path == "/stream" {
            guard demo == "live", req.headers["x-track"] == track,
                  let seq = Int(req.headers["x-sequence"] ?? "") else { return reply(invalid) }
            if req.path == "/packet" {
                guard req.local else { return reply(denied) }
                guard req.body.count == 16+4096*4, seq > (packets.last?.seq ?? -1) else { return reply(invalid) }
                lastPacket = milliseconds()
                packets.append((seq,req.body))
                if packets.count > 16 { packets.removeFirst() }
                return reply(.json([:]))
            }
            var bytes = Data()
            for item in packets where item.seq > seq { bytes.append(item.data) }
            return reply(Response(type:"application/octet-stream",bytes:bytes))
        }
        if req.path == "/audio" {
            guard req.headers["x-track"] == track else { return reply(.error(409,"The track changed.")) }
            if demo.isEmpty { return reply(Response(type:"application/octet-stream",bytes:audio)) }
            let wave = demo == "surround"
            guard let data = try? Data(contentsOf:web.appendingPathComponent(demo+(wave ? ".wav" : ".m4a"))) else { return reply(invalid) }
            return reply(Response(type:wave ? "audio/wav" : "audio/mp4",bytes:data))
        }
        if req.path == "/qr" && req.local, let link = req.headers["x-link"], links.contains(link),
           let filter = CIFilter(name:"CIQRCodeGenerator", parameters:["inputMessage":Data(link.utf8),"inputCorrectionLevel":"M"]),
           let ci = filter.outputImage?.transformed(by:CGAffineTransform(scaleX:9,y:9)),
           let png = CIContext(options:[.useSoftwareRenderer:true]).pngRepresentation(of:ci,format:.RGBA8,colorSpace:CGColorSpaceCreateDeviceRGB()) {
            return reply(Response(type:"image/png",bytes:png))
        }
        if req.path == "/upload" && req.local {
            guard let encoded = req.headers["x-name"],let filename = encoded.removingPercentEncoding,
                  let length = Double(req.headers["x-duration"] ?? ""),length > 0,length <= 600,!req.body.isEmpty else { return reply(invalid) }
            audio = req.body
            select(String(filename.prefix(90)),"",length)
            changed()
            return reply(snapshot(id))
        }
        guard req.path == "/api" else { return reply(.error(404,"Not found.")) }
        switch action {
        case "state":
            if args["version"] as? Int == version {
                polls.removeValue(forKey:id)?.reply(snapshot(id))
                polls[id] = Poll(id:id,reply:reply)
                return
            }
            return reply(snapshot(id))
        case "leave":
            if req.local { end() } else { guests.removeValue(forKey:id); changed() }
            return reply(.json(["ok":true]))
        case "ready":
            guard args["track"] as? String == track else { return reply(snapshot(id)) }
            if req.local {
                guard let length = args["duration"] as? Double,length > 0,length <= 601 else { return reply(invalid) }
                host.ready = true
                duration = length
            } else { guests[id]?.ready = true }
        default:
            guard req.local else { return reply(denied) }
            switch action {
            case "calibrate":
                guard !playing, demo != "live", host.ready, guests.count < 8,
                      !guests.isEmpty, guests.values.allSatisfy({$0.ready}) else {
                    return reply(.error(400,"Pause playback and connect 2–8 ready speakers."))
                }
                calibrationIDs = [secret] + guests.keys.sorted()
                calibrationAt = milliseconds()+1250
                corrections.removeAll()
            case "adjust":
                guard args["at"] as? Double == calibrationAt,
                      let values = args["values"] as? [Double], values.count == calibrationIDs.count,
                      values.allSatisfy({abs($0)<=250}), !playing else { return reply(invalid) }
                corrections = values
            case "live":
                select(name.isEmpty ? "Live audio" : name,"live",0)
                lastPacket = milliseconds()
                host.ready = true
            case "demo":
                let names = ["tide":"High Tide","nova":"Afterglow","click":"Timing check","surround":"5.1 speaker check"]
                guard let key = args["demo"] as? String,let label = names[key] else { return reply(invalid) }
                select(label,key,0)
            case "transport":
                guard demo != "live", host.ready, args["track"] as? String == track, let play = args["playing"] as? Bool else { return reply(invalid) }
                calibrationIDs.removeAll()
                let now = milliseconds()
                let boundary = now + (playing ? 450 : 850)
                let position = (args["position"] as? Double) ?? (offset + (playing ? max(0,boundary-at)/1000 : 0))
                offset = position >= duration ? 0 : max(0,position)
                at = boundary
                playing = play
            default: return reply(invalid)
            }
        }
        changed()
        reply(snapshot(id))
    }
}
private extension Request {
    var jsonIfAPI: JSON { path == "/api" ? json : [:] }
}

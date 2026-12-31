import Foundation
import AppKit

let web = URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("Sync/Web")
let server = try LocalHTTP(web:web)
server.start { result in
    switch result {
    case .failure(let error):
        print(error)
        exit(1)
    case .success(let url):
        print("Sync is running. Keep this window open during your party.\n\(url)\nPress Control-C to stop.")
        fflush(stdout)
        if !CommandLine.arguments.contains("--no-open") {
            DispatchQueue.main.async { NSWorkspace.shared.open(url) }
        }
    }
}
dispatchMain()

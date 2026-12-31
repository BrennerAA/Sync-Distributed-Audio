import SwiftUI
import WebKit
import StoreKit
import AVFoundation

@main
struct SyncApp: App {
    var body: some Scene {
        WindowGroup {
            SyncView()
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
        }
    }
}

struct SyncView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> HostController { HostController() }
    func updateUIViewController(_ controller: HostController, context: Context) {}
}

final class HostController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private var web: WKWebView!
    private var server: LocalHTTP?
    private var url: URL?
    private let productID = "ie.syncaudio.sync.pro"
    private var product: Product?
    private var owned = false
    private var purchasing = false
    private var observer: Task<Void,Never>?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red:11/255,green:12/255,blue:14/255,alpha:1)
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name:"store")
        web = WKWebView(frame:view.bounds, configuration:config)
        web.isOpaque = false
        web.backgroundColor = view.backgroundColor
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.autoresizingMask = [.flexibleWidth,.flexibleHeight]
        web.navigationDelegate = self
        view.addSubview(web)
        UIApplication.shared.isIdleTimerDisabled = true
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode:.default)
        observer = Task { [weak self] in
            for await result in Transaction.updates {
                guard let self, case .verified(let transaction) = result,
                      transaction.productID == self.productID else { continue }
                await self.entitlements()
                await transaction.finish()
                self.notify()
            }
        }
        start()
    }
    private func start() {
        do {
            guard let resources = Bundle.main.resourceURL else { throw URLError(.fileDoesNotExist) }
            let host = try LocalHTTP(web:resources.appendingPathComponent("Web"))
            server = host
            host.start { [weak self] result in
                DispatchQueue.main.async {
                    guard let self else { return }
                    switch result {
                    case .success(let url):
                        self.url = url
                        self.web.load(URLRequest(url:url))
                    case .failure(let error): self.showError(error)
                    }
                }
            }
        } catch { showError(error) }
    }
    private func showError(_ error: Error) {
        let alert = UIAlertController(title:"Couldn’t open Sync",message:error.localizedDescription,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"Try again",style:.default) { [weak self] _ in self?.start() })
        present(alert,animated:true)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showError(error)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if let url { webView.load(URLRequest(url:url)) }
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
        decisionHandler(action.request.url?.host == "127.0.0.1" && action.request.url?.port == url?.port ? .allow : .cancel)
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == "127.0.0.1",
              message.frameInfo.securityOrigin.port == url?.port,
              let data = message.body as? [String:String], let action = data["action"] else { return }
        if action == "join", let text = data["url"], let link = URL(string:text),link.scheme == "http",
           link.fragment?.hasPrefix("join=") == true, link.port != nil {
            UIApplication.shared.open(link)
            return
        }
        Task { await self.handleStore(action) }
    }
    private func entitlements() async {
        var unlocked = false
        for await result in Transaction.currentEntitlements {
            if case .verified(let transaction) = result,
               transaction.productID == productID, transaction.revocationDate == nil { unlocked = true }
        }
        owned = unlocked
    }
    private func notify(_ message: String = "") {
        let data: JSON = ["owned":owned,"price":product?.displayPrice ?? "","message":message]
        web.callAsyncJavaScript("window.storeUpdate(data)",arguments:["data":data],in:nil,in:.page,completionHandler:nil)
    }
    private func handleStore(_ action: String) async {
        guard !purchasing else { return }
        purchasing = true
        defer { purchasing = false }
        do {
            if action == "restore" { try await AppStore.sync() }
            await entitlements()
            notify()
            if owned { return }
            if action == "restore" { return notify("No previous purchase found.") }
            if product == nil { product = try await Product.products(for:[productID]).first }
            guard let product else {
                if action != "refresh" { notify("Sync Pro is unavailable in this storefront.") }
                return
            }
            if action != "purchase" { return notify() }
            switch try await product.purchase() {
            case .success(.verified(let transaction)):
                await entitlements()
                await transaction.finish()
                notify()
            case .success(.unverified): notify("Couldn’t verify this purchase.")
            case .pending: notify("Waiting for purchase approval.")
            default: break
            }
        } catch {
            if action != "refresh" { notify("The store is unavailable. Try again later.") }
        }
    }
}

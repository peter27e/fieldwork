// A window with Safari's engine and a watchdog, for run.ts. It opens a page, runs a script in it and prints what the script reports, one line each.
// usage: window <url> <file: script before the page's own> <file: script to run> <seconds at most> <file for a sample of a page that hangs>
// It ends with 0 when the script says END, with 1 when the page or the script fails, takes too long or hangs. The page has to show that it is alive: ALIVE, or any other line.
import AppKit
import WebKit

func say(_ s: String) {
  print(s)
  fflush(stdout)
}

// what was heard from the page last; while it loads it may be silent for longer
var heard = Date()
var started = false

final class Host: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
  let script: String
  init(script: String) { self.script = script }
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
    let s = "\(m.body)"
    heard = Date()
    started = true
    if s == "END" { exit(0) }
    if s != "ALIVE" { say(s) }
  }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
    w.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { r in
      if case .failure(let e) = r { say("PROBLEM \((e as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? e.localizedDescription)"); exit(1) }
    }
  }
  func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { say("PROBLEM not loaded: \(e.localizedDescription)"); exit(1) }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { say("PROBLEM not loaded: \(e.localizedDescription)"); exit(1) }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { say("PROBLEM the page crashed"); exit(1) }
}

let a = CommandLine.arguments
guard a.count == 6, let url = URL(string: a[1]), let limit = Double(a[4]) else { say("PROBLEM wrong arguments"); exit(1) }
let text = { (path: String) in try! String(contentsOfFile: path, encoding: .utf8) }
let app = NSApplication.shared
app.setActivationPolicy(.accessory) // no icon in the dock
let conf = WKWebViewConfiguration()
conf.websiteDataStore = .nonPersistent() // a new visitor every time
let host = Host(script: text(a[3]))
conf.userContentController.add(host, name: "log")
conf.userContentController.addUserScript(WKUserScript(source: text(a[2]), injectionTime: .atDocumentStart, forMainFrameOnly: true))
let frame = NSRect(x: 0, y: 0, width: 1440, height: 812)
let window = NSWindow(contentRect: frame, styleMask: [.titled], backing: .buffered, defer: false)
let view = WKWebView(frame: frame, configuration: conf)
view.navigationDelegate = host
window.contentView = view
window.orderBack(nil) // behind everything else
// macOS slows down what nobody sees; this is wanted work
let wanted = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "plays the scenes")
let occlusion = Selector(("_setWindowOcclusionDetectionEnabled:"))
if view.responds(to: occlusion) { _ = view.perform(occlusion, with: nil) } // nil stands for "no" here
view.load(URLRequest(url: url))
DispatchQueue.main.asyncAfter(deadline: .now() + limit) { say("PROBLEM not finished after \(Int(limit)) s"); exit(1) }

// a page that is silent for four seconds hangs: note what it is doing, and stop.
// (Asking it would not do: with one frame after the other it may be too busy for the question.)
var hangs = false
Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in
  if !hangs && Date().timeIntervalSince(heard) > (started ? 4 : 20) {
    hangs = true
    say("PROBLEM the page hangs")
    let pid = (view.value(forKey: "_webProcessIdentifier") as? Int32) ?? 0
    let sample = Process()
    sample.executableURL = URL(fileURLWithPath: "/usr/bin/sample")
    sample.arguments = ["\(pid)", "1", "-mayDie", "-file", a[5]]
    sample.standardOutput = FileHandle.nullDevice
    sample.standardError = FileHandle.nullDevice
    sample.terminationHandler = { _ in exit(1) }
    do { try sample.run() } catch { exit(1) }
  }
}
app.run()

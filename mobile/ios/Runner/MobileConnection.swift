import CryptoKit
import Flutter
import Foundation
import Network
import Security

private final class ComputerTrust: NSObject, URLSessionTaskDelegate {
  private let host: String
  private let pin: String

  init(host: String, pin: String) {
    self.host = host
    self.pin = pin
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    let protection = challenge.protectionSpace
    guard protection.authenticationMethod == NSURLAuthenticationMethodServerTrust,
          protection.host == host,
          let trust = protection.serverTrust,
          let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate],
          let leaf = chain.first,
          let key = SecCertificateCopyKey(leaf),
          let bytes = SecKeyCopyExternalRepresentation(key, nil) as Data?,
          bytes.count == 65,
          Data(SHA256.hash(data: bytes)).base64EncodedString() == pin,
          SecTrustSetNetworkFetchAllowed(trust, false) == errSecSuccess,
          SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, host as CFString)) == errSecSuccess,
          SecTrustSetAnchorCertificates(trust, [leaf] as CFArray) == errSecSuccess,
          SecTrustSetAnchorCertificatesOnly(trust, true) == errSecSuccess,
          SecTrustEvaluateWithError(trust, nil) else {
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }
    completionHandler(.useCredential, URLCredential(trust: trust))
  }
}

@MainActor
final class MobileConnection: NSObject, FlutterStreamHandler {
  private var reading: Task<Void, Never>?

  func onCancel(withArguments arguments: Any?) -> FlutterError? {
    reading?.cancel()
    reading = nil
    return nil
  }

  func onListen(withArguments arguments: Any?, eventSink events: @escaping FlutterEventSink) -> FlutterError? {
    guard let fields = arguments as? [String: String],
          let host = fields["host"], IPv4Address(host) != nil,
          let operation = fields["operation"], ["pair", "bots", "forget", "action"].contains(operation),
          let pin = fields["pin"], let body = fields["body"],
          let url = URL(string: "https://\(host):4318/\(operation)") else {
      return FlutterError(code: "invalid", message: nil, details: nil)
    }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.httpBody = Data(body.utf8)
    request.timeoutInterval = operation == "pair" ? 125 : 18
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    if let token = fields["token"] {
      request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
    }
    reading?.cancel()
    let delegate = ComputerTrust(host: host, pin: pin)
    reading = Task {
      let config = URLSessionConfiguration.ephemeral
      config.urlCache = nil
      config.httpCookieStorage = nil
      config.urlCredentialStorage = nil
      config.tlsMinimumSupportedProtocolVersion = .TLSv12
      let session = URLSession(configuration: config, delegate: delegate, delegateQueue: nil)
      defer { session.invalidateAndCancel() }
      do {
        let (bytes, response) = try await session.bytes(for: request, delegate: delegate)
        guard let http = response as? HTTPURLResponse, response.url == url else {
          throw URLError(.badServerResponse)
        }
        let streaming = http.statusCode == 200 && operation == "bots"
        guard response.mimeType == (streaming ? "text/event-stream" : "application/json") else {
          throw URLError(.badServerResponse)
        }
        var data = Data()
        for try await byte in bytes {
          try Task.checkCancellation()
          if streaming && byte == 10 {
            if data.starts(with: "data: ".utf8) {
              events(FlutterStandardTypedData(bytes: data.dropFirst(6)))
            }
            data.removeAll(keepingCapacity: true)
          } else {
            guard data.count < 1048576 else { throw URLError(.dataLengthExceedsMaximum) }
            data.append(byte)
          }
        }
        if Task.isCancelled { return }
        if !streaming { events(FlutterStandardTypedData(bytes: data)) }
        events(FlutterEndOfEventStream)
      } catch {
        if Task.isCancelled { return }
        let code: String
        switch (error as? URLError)?.code {
        case .cancelled, .userCancelledAuthentication, .serverCertificateUntrusted,
             .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid, .serverCertificateHasBadDate,
             .secureConnectionFailed:
          code = "identity"
        case .badServerResponse, .dataLengthExceedsMaximum:
          code = "invalid"
        default:
          code = "offline"
        }
        events(FlutterError(code: code, message: nil, details: nil))
        events(FlutterEndOfEventStream)
      }
    }
    return nil
  }
}

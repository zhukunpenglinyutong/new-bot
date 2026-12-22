import AVFoundation
import Flutter
import UIKit
import VisionKit

@available(iOS 16, *)
@MainActor
final class InvitationScanner: NSObject, DataScannerViewControllerDelegate {
  private var completion: FlutterResult?
  private weak var scanner: DataScannerViewController?

  init(completion: @escaping FlutterResult) {
    self.completion = completion
  }

  func start() {
    guard DataScannerViewController.isSupported else { return fail("camera") }
    Task {
      guard await AVCaptureDevice.requestAccess(for: .video) else { return fail("permission") }
      guard DataScannerViewController.isAvailable,
            let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
              .first(where: { $0.activationState == .foregroundActive }),
            let presenter = scene.keyWindow?.rootViewController,
            presenter.presentedViewController == nil else { return fail("camera") }
      let reader = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])])
      scanner = reader
      reader.delegate = self
      reader.navigationItem.leftBarButtonItem = UIBarButtonItem(
        barButtonSystemItem: .cancel, target: self, action: #selector(cancel))
      let sheet = UINavigationController(rootViewController: reader)
      sheet.modalPresentationStyle = .fullScreen
      presenter.present(sheet, animated: true) { [weak self] in
        do { try reader.startScanning() } catch { self?.fail("camera") }
      }
    }
  }

  func dataScanner(_ dataScanner: DataScannerViewController, didAdd added: [RecognizedItem],
                   allItems: [RecognizedItem]) {
    for case .barcode(let barcode) in added {
      if let text = barcode.payloadStringValue { return finish(text) }
    }
  }

  func dataScanner(_ dataScanner: DataScannerViewController,
                   becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
    fail("camera")
  }

  @objc private func cancel() { finish(nil) }
  private func fail(_ code: String) { finish(FlutterError(code: code, message: nil, details: nil)) }

  private func finish(_ value: Any?) {
    guard let reply = completion else { return }
    completion = nil
    scanner?.stopScanning()
    if let controller = scanner?.navigationController {
      controller.dismiss(animated: true) { reply(value) }
    } else {
      reply(value)
    }
  }
}

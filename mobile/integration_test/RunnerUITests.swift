import XCTest

@MainActor
final class RunnerUITests: XCTestCase {
  private let app = XCUIApplication()
  private var draft: XCUIElement { app.textFields.firstMatch }

  private func button(_ label: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
  }

  private func tap(_ label: String) {
    let control = button(label)
    XCTAssertTrue(control.waitForExistence(timeout: 8), label)
    control.tap()
  }

  private func write(_ text: String) {
    XCTAssertTrue(draft.waitForExistence(timeout: 5))
    draft.tap()
    draft.typeText(text)
    XCTAssertEqual(draft.value as? String, text)
  }

  private func switchChat(from current: String, to next: String) {
    tap(current)
    tap(next)
    tap("主 Bot")
    XCTAssertTrue(button(next).waitForExistence(timeout: 5))
  }

  func testDraftIsolation() throws {
    continueAfterFailure = false
    app.launchArguments = ["-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
    app.launch()
    XCTAssertTrue(button("这台手机").waitForExistence(timeout: 10))
    tap("主 Bot")
    if draft.waitForExistence(timeout: 5), draft.value as? String != "周末计划" {
      write("周末计划")
    }
    let target = try XCTUnwrap(ProcessInfo.processInfo.environment["FLUTTER_TARGET"])
    switch URL(fileURLWithPath: target).lastPathComponent {
    case "main.dart":
      XCTAssertFalse(button("演示").exists)
      tap("发送")
      XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "请先在本机设置")).firstMatch.waitForExistence(timeout: 6))
      XCTAssertEqual(draft.value as? String, "周末计划")
      tap("这台手机")
      XCTAssertTrue(button("独立使用").waitForExistence(timeout: 5))
      XCTAssertFalse(button("电脑").exists)
      tap("独立使用")
      tap("返回")
      tap("主 Bot")
      XCTAssertEqual(draft.value as? String, "周末计划")
      tap("返回")
      tap("连接电脑")
      write("http://127.0.0.1:4317")
      tap("核对电脑")
      let invalid = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "邀请或返回的数据无效"))
      XCTAssertTrue(invalid.firstMatch.waitForExistence(timeout: 5))
      XCTAssertFalse(button("确认并请求连接").exists)
      tap("取消")
      app.terminate()
      app.launch()
      XCTAssertTrue(button("这台手机").waitForExistence(timeout: 10))
      tap("主 Bot")
      XCTAssertEqual(draft.value as? String, "周末计划")
      tap("返回")
      tap("新建 Bot")
      write("编辑助手")
      tap("保存")
      tap("编辑助手")
      tap("职责与记忆")
      XCTAssertTrue(app.textFields.firstMatch.waitForExistence(timeout: 5))
      XCTAssertEqual(app.textFields.firstMatch.value as? String, "编辑助手")
      tap("保存")
      tap("返回")
      tap("本机设置")
      XCTAssertTrue(app.switches.firstMatch.waitForExistence(timeout: 5))
      XCTAssertEqual(app.switches.firstMatch.value as? String, "0")
      tap("English")
      XCTAssertTrue(app.descendants(matching: .any)["Phone settings"].waitForExistence(timeout: 5))
      tap("System")
    case "main_demo.dart":
      try checkComputers()
    default:
      XCTFail("Run with FLUTTER_TARGET=lib/main.dart or lib/main_demo.dart")
    }
  }

  private func checkComputers() throws {
    switchChat(from: "这台手机", to: "电脑 A")
    write("私人项目")
    switchChat(from: "电脑 A", to: "电脑 B")
    let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.46, dy: 0.3))
    let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.46, dy: 0.77))
    for _ in 1...4 {
      start.press(forDuration: 0.08, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.1)
    }
    write("公司周报")
    var previous = CGRect.zero
    let settled = NSPredicate { [self] _, _ in
      let frame = MainActor.assumeIsolated { draft.frame }
      defer { previous = frame }
      return previous == frame
    }
    expectation(for: settled, evaluatedWith: app)
    waitForExpectations(timeout: 8)
    let input = draft.frame
    let headerBottom = button("电脑 B").frame.maxY
    let marker = try XCTUnwrap(app.staticTexts.allElementsBoundByIndex.first {
      $0.label.contains("周报第") && $0.frame.minY >= headerBottom && $0.frame.maxY <= input.minY
    })
    let label = marker.label
    let position = marker.frame
    tap("延迟 A 的消息")
    XCTAssertTrue(button("重连 A").waitForExistence(timeout: 6))
    XCTAssertEqual(app.staticTexts[label].frame, position)
    XCTAssertEqual(draft.frame, input)
    XCTAssertEqual(draft.value as? String, "公司周报")
    XCTAssertTrue(button("收起键盘").exists)
    tap("电脑 B")
    XCTAssertTrue(button("离线 · 1 条未读").waitForExistence(timeout: 5))
    tap("电脑 A")
    XCTAssertTrue(button("1 条未读").waitForExistence(timeout: 5))
    tap("主 Bot")
    XCTAssertTrue(button("电脑 A · 离线").waitForExistence(timeout: 5))
    XCTAssertEqual(draft.value as? String, "私人项目")
    let updates = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "第 2 版已整理好"))
    XCTAssertEqual(updates.count, 1)
    tap("重连 A")
    XCTAssertTrue(button("延迟 A 的消息").waitForExistence(timeout: 5))
    XCTAssertFalse(button("离线").exists)
    XCTAssertFalse(app.staticTexts["旧连接的消息"].exists)
    switchChat(from: "电脑 A", to: "这台手机")
    XCTAssertEqual(draft.value as? String, "周末计划")
    switchChat(from: "这台手机", to: "电脑 B")
    XCTAssertEqual(draft.value as? String, "公司周报")
  }
}

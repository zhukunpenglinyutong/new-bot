import 'phone_test_host.dart';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/main.dart' as app;
import 'package:new_bot_mobile/main_demo.dart' as demo;

void main() {
  phoneTestHost();
  testWidgets(
    'Offline startup has one device and drafts are private to each bot',
    (tester) async {
      tester.platformDispatcher.localesTestValue = const [Locale('zh')];
      addTearDown(tester.platformDispatcher.clearLocalesTestValue);
      app.main();
      await tester.pumpAndSettle();
      expect(find.text('New Bot'), findsOneWidget);
      await tap(tester, '这台手机');
      expect(find.text('本机 · 独立使用'), findsOneWidget);
      expect(find.text('电脑 A'), findsNothing);
      expect(find.text('演示'), findsNothing);
      await tester.tapAt(const Offset(12, 12));
      await tester.pumpAndSettle();
      await tap(tester, '主 Bot');
      expect(find.text('这台手机'), findsOneWidget);
      expect(find.bySemanticsLabel(RegExp(r"^草稿\n给主 Bot 写草稿")), findsOneWidget);
      await tester.enterText(find.byType(EditableText), '周末计划');
      await back(tester, '返回');
      expect(find.text('草稿 · 周末计划'), findsOneWidget);
      await tap(tester, '秘书 Bot');
      expect(find.text('周末计划'), findsNothing);
      await back(tester, '返回');
      await tap(tester, '主 Bot');
      expect(find.text('周末计划'), findsOneWidget);
      expect(find.bySemanticsLabel('发送'), findsOneWidget);
    },
  );

  testWidgets(
    'The English menu follows the chat and switching returns to the selected list',
    (tester) async {
      demo.main();
      await tester.pumpAndSettle();
      await tap(tester, 'Main bot');
      await tap(tester, 'This phone');
      await tap(tester, 'Computer B');
      expect(find.text('My bots'), findsOneWidget);
      await tap(tester, 'Main bot');
      expect(find.text('Computer B'), findsOneWidget);
      expect(find.text('Write a draft for Main bot…'), findsOneWidget);
      await back(tester, 'Back');
      expect(find.text('Computer B'), findsOneWidget);
    },
  );

  testWidgets(
    'Reduced motion leaves the chat in place and keeps the edge swipe to go back',
    (tester) async {
      final platform = tester.platformDispatcher;
      platform.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(
        disableAnimations: true,
      );
      addTearDown(platform.clearAllTestValues);
      app.main();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Main bot'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 5));
      final draft = find.byType(EditableText);
      final start = tester.getCenter(draft);
      await tester.pumpAndSettle();
      expect(tester.getCenter(draft), start);
      await tester.dragFrom(const Offset(2, 300), const Offset(700, 0));
      await tester.pumpAndSettle();
      expect(find.text('My bots'), findsOneWidget);
    },
  );

  testWidgets(
    'The draft and device menu fit a narrow dark screen with large text and reduced motion',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(320, 568);
      final platform = tester.platformDispatcher;
      platform.platformBrightnessTestValue = Brightness.dark;
      platform.textScaleFactorTestValue = 2;
      platform.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(
        disableAnimations: true,
      );
      addTearDown(() {
        tester.view.reset();
        platform.clearAllTestValues();
      });
      demo.main();
      await tester.pumpAndSettle();
      await tap(tester, 'This phone');
      await tap(tester, 'Computer A');
      await tap(tester, 'Main bot');
      tester.view.viewInsets = const FakeViewPadding(bottom: 290);
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(EditableText),
        'a long draft\nline 2\nline 3\nline 4',
      );
      await tester.pumpAndSettle();
      expect(
        tester.getBottomLeft(find.byType(EditableText)).dy,
        lessThanOrEqualTo(278),
      );
      expect(tester.takeException(), isNull);
    },
  );
}

Future<void> tap(WidgetTester tester, String text) async {
  await tester.tap(find.text(text).first);
  await tester.pumpAndSettle();
}

Future<void> back(WidgetTester tester, String label) async {
  await tester.tap(find.bySemanticsLabel(label));
  await tester.pumpAndSettle();
}

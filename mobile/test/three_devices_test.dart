import 'phone_test_host.dart';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/main.dart' as app;
import 'package:new_bot_mobile/main_demo.dart' as demo;

void main() {
  phoneTestHost();
  testWidgets(
    'Three main bots keep their history, reading position, unread count and focused draft',
    (tester) async {
      tester.platformDispatcher.localesTestValue = const [Locale('zh')];
      addTearDown(tester.platformDispatcher.clearLocalesTestValue);
      final input = find.byType(EditableText);
      Future<void> tap(String label) async {
        await tester.tap(find.text(label).first);
        await tester.pumpAndSettle();
      }

      Future<void> switchTo(String current, String target) async {
        await tap(current);
        await tap(target);
        expect(find.text('我的 Bot'), findsOneWidget);
        await tap('主 Bot');
        expect(find.text(target), findsOneWidget);
      }

      Future<void> draft(String text) async {
        await tester.enterText(input, text);
        await tester.pumpAndSettle();
        expect(find.text(text), findsOneWidget);
      }

      demo.main();
      await tester.pumpAndSettle();
      await tap('主 Bot');
      await draft('周末计划');
      await switchTo('这台手机', '电脑 A');
      await draft('私人项目');
      await switchTo('电脑 A', '电脑 B');

      final marker = find.text('周报第 12 项，进展怎么样？');
      await tester.dragUntilVisible(
        marker,
        find.byType(ListView),
        const Offset(0, 175),
      );
      await tester.pumpAndSettle();
      await draft('公司周报');
      final position = tester.getTopLeft(marker);
      final devicePosition = tester.getCenter(find.text('电脑 B'));
      expect(
        find.semantics.byValue('公司周报'),
        isSemantics(isFocused: true, isTextField: true),
      );
      await tap('演示');
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(marker), position);
      expect(tester.getCenter(find.text('电脑 B')), devicePosition);
      expect(
        find.semantics.byValue('公司周报'),
        isSemantics(isFocused: true, isTextField: true),
      );
      expect(find.text('公司周报'), findsOneWidget);
      expect(find.textContaining('私人项目'), findsNothing);
      await tap('电脑 B');
      expect(find.textContaining('离线 · 1 条未读 · 上次同步于北京时间'), findsOneWidget);
      expect(find.text('在线'), findsOneWidget);
      await tap('电脑 A');
      expect(find.text('草稿 · 私人项目'), findsOneWidget);
      expect(find.bySemanticsLabel(RegExp('1 条未读')), findsOneWidget);
      await tap('主 Bot');
      expect(find.text('电脑 A · 离线'), findsOneWidget);
      expect(find.text('私人项目'), findsOneWidget);
      expect(find.textContaining('第 2 版已整理好'), findsOneWidget);
      await tap('重连 A');
      expect(find.text('电脑 A'), findsOneWidget);
      expect(find.text('旧连接的消息'), findsNothing);
      await switchTo('电脑 A', '电脑 B');
      await tester.tap(input);
      await tester.pumpAndSettle();
      expect(find.text('公司周报'), findsOneWidget);
      expect(tester.getTopLeft(marker), position);
      await switchTo('电脑 B', '这台手机');
      expect(find.text('周末计划'), findsOneWidget);
      expect(find.textContaining('私人项目'), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
      app.main();
      await tester.pumpAndSettle();
      await tap('这台手机');
      expect(find.text('电脑 A'), findsNothing);
      expect(find.text('电脑 B'), findsNothing);
      expect(find.textContaining('草稿 ·'), findsNothing);
      expect(find.text('演示'), findsNothing);
    },
  );
}

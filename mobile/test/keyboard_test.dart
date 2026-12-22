import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/app.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/main.dart' as app;
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';
import 'package:new_bot_mobile/pairing/remote_chat.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';

import 'pairing/computer_link_test.dart' show TestTransport, invite;
import 'pairing/session_test.dart' show update;
import 'phone_test_host.dart';

void main() {
  phoneTestHost();
  const draft = 'One\nTwo\nThree\nFour\nFive\nSix';

  testWidgets(
    'Large text keeps the app and device names readable on a small phone',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(375, 667);
      tester.platformDispatcher.textScaleFactorTestValue = 2.5;
      addTearDown(() {
        tester.view.reset();
        tester.platformDispatcher.clearAllTestValues();
      });
      app.main();
      await tester.pumpAndSettle();
      final title = tester.renderObject<RenderParagraph>(find.text('New Bot'));
      expect(title.didExceedMaxLines, isFalse);
      final device = tester.renderObject<RenderParagraph>(
        find.text('This phone'),
      );
      expect(
        device.getBoxesForSelection(
          const TextSelection(baseOffset: 5, extentOffset: 10),
        ),
        hasLength(1),
      );
    },
  );

  Future<void> writeDraft(WidgetTester tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(375, 667);
    tester.view.padding = const FakeViewPadding(top: 20);
    tester.view.viewInsets = const FakeViewPadding(bottom: 300);
    tester.platformDispatcher.textScaleFactorTestValue = 2.5;
    addTearDown(() {
      tester.view.reset();
      tester.platformDispatcher.clearAllTestValues();
    });
    await tester.pumpAndSettle();
    final field = find.byType(EditableText);
    await tester.enterText(field, draft);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(tester.getBottomRight(field).dy, lessThanOrEqualTo(367));
    expect(
      tester.getBottomRight(find.bySemanticsLabel('Send')).dy,
      lessThanOrEqualTo(367),
    );
    expect(find.bySemanticsLabel('Send').hitTestable(), findsOneWidget);
  }

  testWidgets(
    'The local composer leaves the refusal visible above the keyboard',
    (tester) async {
      app.main();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Main bot'));
      await tester.pumpAndSettle();
      await writeDraft(tester);
      final editor = find.byType(EditableText);
      await tester.tap(find.bySemanticsLabel('Send'));
      await tester.pumpAndSettle();
      expect(find.text(draft), findsOneWidget);
      expect(
        find.bySemanticsLabel('Hide keyboard').hitTestable(),
        findsOneWidget,
      );
      final notice = find.textContaining('Enable the on-device');
      expect(notice, findsOneWidget);
      final viewport = find.ancestor(
        of: notice,
        matching: find.byType(SingleChildScrollView),
      );
      expect(tester.getSize(viewport).height, greaterThan(0));
      expect(
        tester.getBottomLeft(viewport).dy,
        lessThan(tester.getTopLeft(editor).dy),
      );
      await tester.drag(viewport, const Offset(0, -400));
      await tester.pumpAndSettle();
      expect(
        tester.getBottomLeft(notice).dy,
        lessThan(tester.getTopLeft(editor).dy),
      );
      expect(
        find.bySemanticsLabel('Run short task').hitTestable(),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'A remote reply keeps the quote, recipient and send button above the keyboard',
    (tester) async {
      final transport = TestTransport();
      final store = PhoneStore.open(':memory:');
      addTearDown(store.close);
      final link = ComputerLink(transport, store: store);
      addTearDown(link.dispose);
      await link.pair(invite);
      transport.feeds.single.add(update('one', 'Earlier message'));
      final device = link.computer ?? fail('Pair the test computer first');
      await tester.pumpWidget(
        NewBot(
          home: RemoteChat(
            link: link,
            device: device,
            devices: [device],
            bot: Bot.chief,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Quote'));
      await tester.pumpAndSettle();
      await writeDraft(tester);
      expect(find.text('example.org').hitTestable(), findsOneWidget);
      expect(find.text('Cancel').hitTestable(), findsOneWidget);
      transport.error = Problem.offline;
      await tester.tap(find.bySemanticsLabel('Send'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(transport.actions.single['quote'], 1);
      expect(find.text('example.org').hitTestable(), findsOneWidget);
      expect(find.bySemanticsLabel('Send').hitTestable(), findsOneWidget);
      expect(find.text(draft), findsOneWidget);
    },
  );
}

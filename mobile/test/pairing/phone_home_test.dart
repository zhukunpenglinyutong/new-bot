import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/app.dart';
import 'package:new_bot_mobile/pairing/phone_home.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';

import 'computer_link_test.dart' show TestTransport, invite;

void main() {
  testWidgets('Android discloses scanner metrics before starting a scan', (
    tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    await tester.pumpWidget(
      NewBot(home: PhoneHome(transports: [TestTransport()])),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('Connect a computer'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Google ML Kit'), findsOneWidget);
    expect(find.byType(EditableText), findsOneWidget);
    debugDefaultTargetPlatformOverride = null;
  });
  testWidgets(
    'A locked keychain keeps local bots available and offers a retry',
    (tester) async {
      final transport = TestTransport()..error = Problem.storage;
      await tester.pumpWidget(NewBot(home: PhoneHome(transports: [transport])));
      await tester.pumpAndSettle();
      expect(find.text('Main bot'), findsOneWidget);
      expect(find.bySemanticsLabel('Connect a computer'), findsNothing);
      transport.error = null;
      await tester.tap(find.text('Reconnect'));
      await tester.pumpAndSettle();
      expect(find.bySemanticsLabel('Connect a computer'), findsOneWidget);
    },
  );
  testWidgets(
    'Confirming the Mac shows only the approved names and never opens local chat for a remote bot',
    (tester) async {
      final transport = TestTransport();
      await tester.pumpWidget(NewBot(home: PhoneHome(transports: [transport])));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('Connect a computer'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(EditableText),
        'NB1 ${invite.host} ${invite.pin} ${invite.nonce}',
      );
      await tester.tap(find.text('Check computer'));
      await tester.pumpAndSettle();
      expect(transport.saved, isNull);
      await tester.tap(find.text('Confirm and request access'));
      await tester.pumpAndSettle();
      expect(transport.saved, isNotNull);
      transport.feeds.single.add(Snapshot(0, {'chief': 'Shared'}));
      await tester.pumpAndSettle();
      expect(find.text('Shared'), findsOneWidget);
      expect(find.text('Secretary bot'), findsNothing);
      await tester.tap(find.text('Shared'));
      await tester.pumpAndSettle();
      expect(find.byType(EditableText), findsNothing);
      expect(find.bySemanticsLabel('Remove computer'), findsOneWidget);
      await tester.tap(find.text('Remove computer'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Remove computer').last);
      await tester.pumpAndSettle();
      expect(transport.saved, isNull);
      expect(find.text('Shared'), findsNothing);
      expect(find.text('This phone'), findsOneWidget);
    },
  );
}

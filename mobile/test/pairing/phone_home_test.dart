import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/app.dart';
import 'package:new_bot_mobile/pairing/phone_home.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';

import 'computer_link_test.dart' show TestTransport, invite;

void main() {
  testWidgets(
    'Confirming the Mac shows only the approved names and never opens local chat for a remote bot',
    (tester) async {
      final transport = TestTransport();
      await tester.pumpWidget(NewBot(home: PhoneHome(transport: transport)));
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

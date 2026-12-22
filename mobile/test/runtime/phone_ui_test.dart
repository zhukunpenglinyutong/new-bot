import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/app.dart';
import 'package:new_bot_mobile/devices/bot_list.dart';
import 'package:new_bot_mobile/runtime/phone_runtime.dart';
import 'package:new_bot_mobile/runtime/phone_scope.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';

void main() {
  testWidgets(
    'A new bot saves its own profile, keeps a refused draft and can complete a short task',
    (tester) async {
      final store = PhoneStore.open(':memory:');
      addTearDown(store.close);
      final local = PhoneRuntime(store, (prompt) => Stream.value('Result'));
      addTearDown(local.dispose);
      await tester.pumpWidget(
        PhoneScope(
          runtime: local,
          child: const NewBot(home: BotList()),
        ),
      );
      Future<void> press(String label) async {
        await tester.tap(find.bySemanticsLabel(label).last);
        await tester.pumpAndSettle();
      }

      await press('New bot');
      await tester.enterText(find.byType(EditableText).first, 'Editor');
      await tester.enterText(find.byType(EditableText).last, 'Local memory');
      await tester.pump();
      await press('Save');
      await press('Editor');
      await tester.enterText(find.byType(EditableText), 'Outline');
      await press('Send');
      expect(find.textContaining('Enable the on-device'), findsOneWidget);
      expect(store.bots.last.draft, 'Outline');
      local.allow(true);
      await tester.pumpAndSettle();
      await press('Run short task');
      expect(find.text('Result'), findsOneWidget);
      expect(store.bots.last.memory, 'Local memory');
      expect(store.bots.last.draft, isEmpty);
    },
  );
}

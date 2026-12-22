import 'package:new_bot_mobile/app.dart';
import 'package:new_bot_mobile/pairing/remote_chat.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';
import 'package:new_bot_mobile/pairing/session.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';

import 'computer_link_test.dart' show TestTransport, invite, sample, token;

Snapshot update(String grant, String text, [int sequence = 0]) => Snapshot(
  sequence,
  {'chief': 'Main'},
  (
    grant: grant,
    recipient: 'example.org',
    permissions: {'read', 'send'},
    threads: <String, SharedThread>{
      'chief': (
        messages: [(id: '1', sequence: 1, text: text, isUser: false)],
        tasks: [],
        questions: [],
        reply: null,
      ),
    },
  ),
);

void main() {
  testWidgets('Stopping uses the selected computer and requires confirmation', (
    tester,
  ) async {
    final first = TestTransport();
    final second = TestTransport();
    final link = ComputerLink(first);
    final other = ComputerLink(second);
    addTearDown(link.dispose);
    addTearDown(other.dispose);
    await link.pair(invite);
    await other.pair(invite);
    first.feeds.single.add(
      Snapshot(
        0,
        {'chief': 'Main'},
        (
          grant: 'one',
          recipient: null,
          permissions: {'read', 'stopTask'},
          threads: {
            'chief': (
              messages: [],
              questions: [],
              reply: null,
              tasks: [
                (
                  id: 'selected',
                  title: 'Check report',
                  status: 'running',
                  step: 1,
                  stopping: false,
                  result: null,
                ),
              ],
            ),
          },
        ),
      ),
    );
    final device = link.computer!;
    await tester.pumpWidget(
      NewBot(
        home: RemoteChat(
          link: link,
          device: device,
          devices: [device, other.computer!],
          bot: Bot.chief,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Check report'), findsOneWidget);
    await tester.tap(find.text('Stop'));
    await tester.pumpAndSettle();
    expect(first.actions, isEmpty);
    await tester.tap(find.text('Stop').last);
    await tester.pumpAndSettle();
    expect(first.actions.single, {
      'kind': 'stopTask',
      'botId': 'chief',
      'taskId': 'selected',
    });
    expect(second.actions, isEmpty);
    expect(find.text('Stopped'), findsNothing);
    first.feeds.single.add(Failure(Problem.revoked));
    await tester.pumpAndSettle();
    expect(find.text('Check report'), findsNothing);
  });

  test('Two computers with the same bot isolate snapshots, drafts and lost receipts through reconnect', () async {
    final store = PhoneStore.open(':memory:');
    addTearDown(store.close);
    final first = TestTransport();
    final second = TestTransport()
      ..saved = Pairing(invite.host, sample(32).replaceFirst('A', 'B'), token);
    var left = ComputerLink(first, store: store);
    final right = ComputerLink(second, store: store);
    addTearDown(right.dispose);
    await left.pair(invite);
    await right.restore();
    first.feeds.single.add(update('one', 'First'));
    second.feeds.single.add(update('two', 'Second'));
    await Future<void>.delayed(Duration.zero);
    left.edit('chief', 'draft');
    right.edit('chief', 'different');
    first.error = Problem.offline;
    await expectLater(left.send('chief'), throwsA(Problem.offline));
    final operation = first.actions.single['operation'];
    left.dispose();
    left = ComputerLink(first, store: store);
    addTearDown(left.dispose);
    first.error = null;
    await left.restore();
    first.feeds.last.add(update('one', 'First'));
    await Future<void>.delayed(Duration.zero);
    expect(first.actions, hasLength(1));
    expect(left.computer?.thread(Bot.chief).draft, 'draft');
    await left.send('chief');
    expect(first.actions.last['operation'], operation);
    expect(second.actions, isEmpty);
    left.edit('chief', 'private');
    first.feeds.last.add(Failure(Problem.revoked));
    await Future<void>.delayed(Duration.zero);
    expect(left.computer?.thread(Bot.chief).draft, isEmpty);
    expect(left.computer?.thread(Bot.chief).history, isEmpty);
    expect(right.computer?.thread(Bot.chief).history.single.text, 'Second');
    expect(right.computer?.thread(Bot.chief).draft, 'different');
  });
}

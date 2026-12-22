import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:new_bot_mobile/app.dart';
import 'package:new_bot_mobile/devices/bot_list.dart';
import 'package:new_bot_mobile/runtime/phone_runtime.dart';
import 'package:new_bot_mobile/runtime/phone_scope.dart';

import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/handoff/handoffs.dart';
import 'package:new_bot_mobile/handoff/handoff_page.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';

import '../pairing/computer_link_test.dart' show TestTransport, invite;
import '../pairing/session_test.dart' show update;

class Host extends TestTransport {
  bool missing = false;
  bool lost = true;
  bool finished = false;
  @override
  Future<Frame> act(Pairing pairing, Map<String, Object> action) async {
    actions.add(action);
    if (lost) throw Problem.offline;
    if (action['kind'] == 'lookup') {
      if (missing) return Receipt(action['operation'].toString(), null);
      return Receipt(action['operation'].toString(), (
        id: 'first',
        title: 'Draft',
        step: 1,
        stopping: false,
        status: finished ? 'done' : 'running',
        result: finished ? 'Complete' : null,
      ));
    }
    return Accepted('first');
  }
}

void main() {
  testWidgets(
    'Missing receipts require a second confirmation with the same operation and unchanged text',
    (tester) async {
      final host = Host()
        ..lost = false
        ..missing = true
        ..finished = true;
      final store = PhoneStore.open(':memory:');
      addTearDown(store.close);
      final link = ComputerLink(host);
      addTearDown(link.dispose);
      await link.pair(invite);
      final snapshot = update('original', 'Main');
      snapshot.session!.permissions.add('handoff');
      host.feeds.single.add(snapshot);
      await tester.pump();
      final service = Handoffs(store.handoffs, [link]);
      addTearDown(service.dispose);
      final operation = operationId();
      await service.submit(
        operation,
        'chief',
        service.targets.single,
        'original text',
      );
      await service.refresh();
      expect(host.actions.map((item) => item['kind']), ['handoff', 'lookup']);
      await tester.pumpWidget(
        NewBot(
          home: ListenableBuilder(
            listenable: service,
            builder: (context, _) => HandoffCard(
              service: service,
              item: service.forBot('chief').single,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Retry with the same ID'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(host.actions, hasLength(2));
      host.missing = false;
      await tester.tap(find.text('Retry with the same ID'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Retry with the same ID').last);
      await tester.pumpAndSettle();
      expect(host.actions[2], host.actions.first);
      expect(host.actions.last['operation'], operation);
      expect(service.forBot('chief'), hasLength(1));
      expect(find.text('Complete'), findsOneWidget);
      await tester.tap(find.text('Start a new task'));
      await tester.pumpAndSettle();
      expect(find.textContaining('This creates another task'), findsOneWidget);
      expect(host.actions, hasLength(4));
    },
  );

  testWidgets(
    'Only edited preview text leaves the phone after selecting and confirming a target',
    (tester) async {
      final host = Host()
        ..lost = false
        ..finished = true;
      final store = PhoneStore.open(':memory:');
      addTearDown(store.close);
      final runtime = PhoneRuntime(store, (prompt) => const Stream.empty());
      addTearDown(runtime.dispose);
      final link = ComputerLink(host);
      addTearDown(link.dispose);
      await link.pair(invite);
      final snapshot = update('original', 'Main');
      snapshot.session!.permissions.add('handoff');
      host.feeds.single.add(snapshot);
      await tester.pump();
      final service = Handoffs(store.handoffs, [link]);
      addTearDown(service.dispose);
      await tester.pumpWidget(
        PhoneScope(
          runtime: runtime,
          child: NewBot(home: BotList(handoffs: service)),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('Main bot').first);
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(EditableText), 'Private draft');
      await tester.tap(find.bySemanticsLabel('Send task to computer'));
      await tester.pumpAndSettle();
      expect(host.actions, isEmpty);
      await tester.tap(find.textContaining('Mac ·').last);
      await tester.enterText(find.byType(EditableText).last, 'Approved text');
      await tester.pumpAndSettle();
      expect(host.actions, isEmpty);
      await tester.ensureVisible(find.text('Confirm task'));
      await tester.tap(find.text('Confirm task'));
      await tester.pumpAndSettle();
      expect(host.actions.first['text'], 'Approved text');
      expect(host.actions.first.toString(), isNot(contains('Private draft')));
      expect(find.text('Complete'), findsOneWidget);
      expect(store.bots.first.draft, 'Private draft');
    },
  );

  test('Double confirmation, lost receipts, restart, and a lost stop never create a second task', () async {
    final directory = Directory.systemTemp.createTempSync();
    addTearDown(() => directory.deleteSync(recursive: true));
    final path = '${directory.path}/db';
    final host = Host();
    final link = ComputerLink(host);
    addTearDown(link.dispose);
    await link.pair(invite);
    final data = update('initial', 'Main');
    data.session!.permissions.addAll(['handoff', 'stopTask']);
    host.feeds.single.add(data);
    await Future<void>.delayed(Duration.zero);
    var store = PhoneStore.open(path);
    var service = Handoffs(store.handoffs, [link]);
    final target = service.targets.single;
    final operation = operationId();
    await Future.wait([
      for (final _ in [1, 2])
        service.submit(operation, 'chief', target, 'only this'),
    ]);
    expect(
      host.actions.where((item) => item['kind'] == 'handoff'),
      hasLength(1),
    );
    expect(service.forBot('chief').single.task, isNull);
    expect(service.forBot('secretary'), isEmpty);
    service.dispose();
    store.close();
    host.lost = false;
    store = PhoneStore.open(path);
    addTearDown(store.close);
    service = Handoffs(store.handoffs, [link]);
    addTearDown(service.dispose);
    await service.refresh();
    final job = service.forBot('chief').single;
    expect(job.task?.status, 'running');
    host.lost = true;
    await service.stop(job);
    expect(service.forBot('chief').single.task?.status, 'running');
    host.lost = false;
    host.finished = true;
    await service.refresh();
    await service.refresh();
    expect(service.forBot('chief').single.task?.result, 'Complete');
    expect(
      host.actions.where((item) => item['kind'] == 'handoff'),
      hasLength(1),
    );
    expect(
      host.actions.where((item) => item['kind'] == 'stopTask'),
      hasLength(1),
    );
    expect(store.history('chief'), isEmpty);
  });
  test(
    'A new pairing cannot retrieve or resubmit a previous operation',
    () async {
      final store = PhoneStore.open(':memory:');
      addTearDown(store.close);
      final host = Host();
      final link = ComputerLink(host, store: store);
      addTearDown(link.dispose);
      final service = Handoffs(store.handoffs, [link]);
      addTearDown(service.dispose);
      for (final grant in ['first', 'next']) {
        await link.pair(invite);
        final data = update(grant, 'Main');
        data.session!.permissions.add('handoff');
        host.feeds.last.add(data);
        await Future<void>.delayed(Duration.zero);
        if (grant == 'first') {
          await service.submit(
            operationId(),
            'chief',
            service.targets.single,
            'input',
          );
          await link.forget();
        }
      }
      final before = host.actions.length;
      await service.refresh();
      final item = service.forBot('chief').single;
      expect(service.linkFor(item), isNull);
      await service.retry(item);
      expect(host.actions, hasLength(before));
    },
  );
}

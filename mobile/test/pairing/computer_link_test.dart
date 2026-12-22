import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';
import 'package:new_bot_mobile/pairing/phone_transport.dart';

class TestTransport implements PhoneTransport {
  final feeds = <StreamController<Frame>>[];
  Pairing? saved;
  Problem? error;
  StreamController<String>? pending;
  @override
  Future<Pairing?> read() async => saved;
  @override
  Future<void> save(Pairing pairing) async {
    saved = pairing;
  }

  @override
  Future<void> remove() async {
    saved = null;
  }

  @override
  Future<String?> scan() async => null;
  @override
  Stream<Frame> watch(Pairing pairing) {
    final feed = StreamController<Frame>();
    feeds.add(feed);
    return feed.stream;
  }

  @override
  Stream<String> pair(Invitation invite, String code) {
    if (error case final issue?) return Stream.error(issue);
    if (pending case final request?) return request.stream;
    final grant = StreamController<String>(onCancel: () async {});
    grant.add(token);
    return grant.stream;
  }

  @override
  Future<void> forget(Pairing pairing) async {}
}

String sample(int size) =>
    base64Url.encode(List.filled(size, 1)).replaceAll('=', '');
final token = sample(32);
final invite = Invitation.parse('NB1 192.168.1.3 $token ${sample(16)}');

void main() {
  late TestTransport host;
  late ComputerLink link;
  setUp(() {
    host = TestTransport();
    link = ComputerLink(host);
  });
  tearDown(() => link.dispose());
  test('Cancelling a pending request releases the connection without storing a later grant', () async {
    final pending = StreamController<String>();
    host.pending = pending;
    final waiting = link.pair(invite);
    expect(link.code, matches(RegExp(r'^\d{6}$')));
    await link.cancelPair();
    pending.add(token);
    await waiting;
    expect(pending.hasListener, isFalse);
    expect(host.saved, isNull);
    expect(link.busy, isFalse);
    expect(link.code, isNull);
    expect(link.computer, isNull);
    await pending.close();
  });
  test('Pause clears names and resume takes a fresh snapshot. A gap stops the stream', () async {
    await link.pair(invite);
    host.feeds.single.add(Snapshot(0, {'chief': 'Before'}));
    await Future<void>.delayed(Duration.zero);
    link.pause();
    expect(link.names, isEmpty);
    expect(link.computer?.isOnline, isFalse);
    link.resume();
    host.feeds.last.add(Snapshot(0, {'chief': 'After'}));
    await Future<void>.delayed(Duration.zero);
    expect(link.names.values, ['After']);
    host.feeds.last.add(Snapshot(2, {'chief': 'Skipped'}));
    await Future<void>.delayed(Duration.zero);
    expect(link.problem, Problem.invalid);
    expect(link.names, isEmpty);
    expect(host.saved, isNotNull);
  });
  test(
    'A certificate mismatch stores nothing and never asks for a list',
    () async {
      host.error = Problem.identity;
      await link.pair(invite);
      expect(link.problem, Problem.identity);
      expect(host.saved, isNull);
      expect(host.feeds, isEmpty);
    },
  );
  test('Reopening restores the pairing and permission loss clears names and credentials', () async {
    await link.pair(invite);
    link.dispose();
    link = ComputerLink(host);
    await link.restore();
    final feed = host.feeds.last;
    feed.add(Snapshot(0, {'chief': 'Example'}));
    await Future<void>.delayed(Duration.zero);
    expect(link.names.values, ['Example']);
    feed.add(Failure(Problem.revoked));
    await Future<void>.delayed(Duration.zero);
    expect(link.problem, Problem.revoked);
    expect(link.names, isEmpty);
    expect(host.saved, isNull);
  });
  test(
    'An older stream and a duplicate sequence never replace the current names',
    () async {
      await link.pair(invite);
      final old = host.feeds.single;
      link.reconnect();
      host.feeds.last.add(Snapshot(0, {'chief': 'B'}));
      old.add(Snapshot(0, {'chief': 'A'}));
      host.feeds.last.add(Snapshot(0, {'chief': 'Old'}));
      await Future<void>.delayed(Duration.zero);
      expect(link.names.values, ['B']);
      await link.forget();
      expect(link.computer, isNull);
      expect(host.saved, isNull);
    },
  );
}

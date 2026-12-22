import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';
import 'package:sqlite3/sqlite3.dart';

void main() {
  late Directory folder;
  late String file;
  setUp(() {
    folder = Directory.systemTemp.createTempSync();
    file = '${folder.path}/phone.db';
  });
  tearDown(() => folder.deleteSync(recursive: true));
  test('A restart keeps bots, duties, memories, drafts and completed conversations separate', () {
    final store = PhoneStore.open(file);
    store.saveBot(id: 'travel', name: 'Trips', duty: 'Plan', memory: 'Bus');
    store.draft('chief', 'Private');
    store.draft('travel', 'Go');
    store.finish('travel', 'Go', 'Done');
    store.close();
    final restored = PhoneStore.open(file);
    addTearDown(restored.close);
    final row = restored.bots.singleWhere((bot) => bot.id == 'travel');
    expect(
      (row.name, row.duty, row.memory, row.draft),
      ('Trips', 'Plan', 'Bus', ''),
    );
    expect(restored.bots.first.draft, 'Private');
    expect(restored.history('travel').map((message) => message.text), [
      'Go',
      'Done',
    ]);
    expect(restored.history('chief'), isEmpty);
  });
  test('Migrating a previous schema retains drafts and a readable backup', () {
    final old = sqlite3.open(file);
    old.execute(
      "CREATE TABLE bots(id TEXT PRIMARY KEY, name TEXT NOT NULL, draft TEXT NOT NULL); INSERT INTO bots VALUES ('chief','','saved'); PRAGMA user_version=1",
    );
    old.close();
    final store = PhoneStore.open(file);
    addTearDown(store.close);
    expect(store.bots.first.draft, 'saved');
    final backup = sqlite3.open('$file.v1', mode: OpenMode.readOnly);
    addTearDown(backup.close);
    expect(backup.userVersion, 1);
    expect(backup.select('SELECT draft FROM bots').first['draft'], 'saved');
  });
  test('A failed migration rolls back every change and preserves the source database', () {
    final old = sqlite3.open(file);
    old.execute(
      "CREATE TABLE bots(id TEXT, memory TEXT); INSERT INTO bots VALUES ('chief','keep'); PRAGMA user_version=1",
    );
    old.close();
    expect(() => PhoneStore.open(file), throwsA(isA<SqliteException>()));
    final source = sqlite3.open(file, mode: OpenMode.readOnly);
    addTearDown(source.close);
    expect(source.userVersion, 1);
    expect(source.select('SELECT * FROM bots').single, {
      'id': 'chief',
      'memory': 'keep',
    });
    expect(File('$file.v1').existsSync(), isTrue);
  });
  test('A future database stays byte-for-byte unchanged', () {
    sqlite3.open(file)
      ..userVersion = 999
      ..close();
    final original = File(file).readAsBytesSync();
    expect(() => PhoneStore.open(file), throwsA(isA<NewerDatabase>()));
    expect(File(file).readAsBytesSync(), original);
  });
}

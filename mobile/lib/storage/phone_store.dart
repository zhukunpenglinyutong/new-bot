import 'dart:io';

import 'package:new_bot_mobile/devices/device.dart';
import 'package:sqlite3/sqlite3.dart';

class NewerDatabase implements Exception {}

typedef Profile = ({
  String id,
  String name,
  String draft,
  String duty,
  String memory,
});

final class PhoneStore {
  PhoneStore._(this._database);
  final Database _database;

  factory PhoneStore.open(String path) {
    final database = sqlite3.open(path);
    final store = PhoneStore._(database);
    try {
      final version = database.userVersion;
      if (version > 2) throw NewerDatabase();
      if (version == 0 &&
          database
              .select("SELECT name FROM sqlite_master WHERE type='table'")
              .isNotEmpty) {
        throw const FormatException('Unrecognized database');
      }
      if (version < 2) {
        if (version > 0) {
          final target = File('$path.v$version');
          final backup = File(
            '${target.path}.${DateTime.now().microsecondsSinceEpoch}',
          );
          database.execute('VACUUM INTO ?', [backup.path]);
          if (!target.existsSync()) backup.renameSync(target.path);
        }
        store._transaction(() {
          if (version == 0) {
            database.execute("""
              CREATE TABLE bots(id TEXT PRIMARY KEY,name TEXT NOT NULL,draft TEXT NOT NULL);
              INSERT INTO bots VALUES ('chief','',''),('secretary','','');
            """);
          }
          database.execute("""
            ALTER TABLE bots ADD COLUMN duty TEXT NOT NULL DEFAULT '';
            ALTER TABLE bots ADD COLUMN memory TEXT NOT NULL DEFAULT '';
            CREATE TABLE messages(seq INTEGER PRIMARY KEY, bot TEXT NOT NULL REFERENCES bots(id), sender INTEGER NOT NULL, body TEXT NOT NULL);
            CREATE INDEX by_bot ON messages(bot,seq);
            CREATE TABLE preferences(id INTEGER PRIMARY KEY CHECK(id=1), allowed INTEGER NOT NULL,language TEXT);
            INSERT INTO preferences VALUES(1,0,NULL);
          """);
          if (store.bots.isEmpty) throw const FormatException('Missing bots');
          database.userVersion = 2;
        });
      }
      database.execute('PRAGMA foreign_keys=ON');
      return store;
    } catch (_) {
      database.close();
      rethrow;
    }
  }

  void _transaction(void Function() work) {
    _database.execute('BEGIN IMMEDIATE');
    try {
      work();
      _database.execute('COMMIT');
    } catch (_) {
      _database.execute('ROLLBACK');
      rethrow;
    }
  }

  List<Profile> get bots => [
    for (final row in _database.select('SELECT * FROM bots ORDER BY rowid'))
      if (row case {
        'id': String id,
        'name': String name,
        'draft': String draft,
        'duty': String duty,
        'memory': String memory,
      })
        (id: id, name: name, draft: draft, duty: duty, memory: memory)
      else
        throw const FormatException('Invalid bot'),
  ];

  void saveBot({
    required String id,
    required String name,
    required String duty,
    required String memory,
  }) => _database.execute(
    """
      INSERT INTO bots(id,name,draft,duty,memory) VALUES(?,?,'',?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,duty=excluded.duty,memory=excluded.memory
    """,
    [id, name, duty, memory],
  );

  void draft(String id, String text) =>
      _database.execute('UPDATE bots SET draft=? WHERE id=?', [text, id]);

  String? get language => switch (_database
      .select('SELECT language FROM preferences')
      .single['language']) {
    'en' => 'en',
    'zh' => 'zh',
    _ => null,
  };
  set language(String? value) => _database.execute(
    'UPDATE preferences SET language=? WHERE id=1',
    [value],
  );

  bool get allowed =>
      _database
          .select('SELECT allowed FROM preferences WHERE id=1')
          .single['allowed'] ==
      1;
  set allowed(bool value) => _database.execute(
    'UPDATE preferences SET allowed=? WHERE id=1',
    [value ? 1 : 0],
  );

  List<Message> history(String id) => [
    for (final row in _database.select(
      'SELECT * FROM messages WHERE bot=? ORDER BY seq',
      [id],
    ))
      if (row case {'seq': int seq, 'body': String body, 'sender': int sender}
          when sender == 0 || sender == 1)
        (id: '$seq', sequence: seq, text: body, isUser: sender == 1)
      else
        throw const FormatException('Invalid message'),
  ];

  void finish(String id, String input, String reply) {
    _transaction(() {
      _database.execute(
        'INSERT INTO messages(bot,sender,body) VALUES(?,1,?),(?,0,?)',
        [id, input, id, reply],
      );
      _database.execute("UPDATE bots SET draft='' WHERE id=? AND draft=?", [
        id,
        input,
      ]);
    });
  }

  void close() => _database.close();
}

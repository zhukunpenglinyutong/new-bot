import type { DatabaseSync } from 'node:sqlite'
import { strings } from '../shared/strings'

// Applied in order on open; a database's `user_version` is how many of them it has seen. Append only, never edit.
// A new kind of stored JSON gets one too, even an empty one: older builds then refuse the file instead of dropping what
// they cannot parse.
const MIGRATIONS = [
  `create table entries (bot_id text not null, seq integer not null, data text not null, primary key (bot_id, seq)) strict;
   create table kv (key text primary key, value text not null) strict;`,
  `alter table entries rename column bot_id to transcript_id;
   create table tasks (id text primary key, bot_id text not null, data text not null) strict;
   create index tasks_by_bot on tasks (bot_id);`,
  'select 1; -- entries of kind task-result',
  'select 1; -- bot flows, and the flow a task or routine follows',
  `create table usage (at integer not null, run_id text not null, transcript_id text not null, bot_id text not null,
     model text not null, input integer not null, cached integer not null, output integer not null) strict;
   create index usage_by_time on usage (at);`,
  'create table deleted (transcript_id text not null, seq integer not null, primary key (transcript_id, seq)) strict;',
  'select 1; -- bot mini apps, and the mini app a task changes',
  'select 1; -- bot skills, and entries of kind skill-answer',
  'select 1; -- bot duties, and entries of kind duty-answer',
  'create table task_processes (task_id text primary key, data text not null) strict;',
  `create table chat_text (
     id integer primary key,
     transcript_id text not null,
     seq integer not null,
     kind text not null,
     at integer not null,
     text text not null,
     unique (transcript_id, seq)
   ) strict;
   create index chat_text_by_at on chat_text (at desc, seq desc);
   create index chat_text_by_transcript on chat_text (transcript_id, at desc, seq desc);
   create virtual table chat_text_fts using fts5(
     text, content='chat_text', content_rowid='id', tokenize='trigram'
   );
   create trigger chat_text_ai after insert on chat_text begin
     insert into chat_text_fts(rowid, text) values (new.id, new.text);
   end;
   create trigger chat_text_ad after delete on chat_text begin
     insert into chat_text_fts(chat_text_fts, rowid, text) values ('delete', old.id, old.text);
   end;
   create trigger entries_to_chat_text after insert on entries
   when case when json_valid(new.data) then json_extract(new.data, '$.kind') in ('user', 'bot', 'from-bot', 'routine', 'task-result') end
     and not exists (select 1 from tasks where tasks.id = new.transcript_id)
   begin
     insert into chat_text (transcript_id, seq, kind, at, text) values (
       new.transcript_id,
       new.seq,
       json_extract(new.data, '$.kind'),
       coalesce(json_extract(new.data, '$.at'), 0),
       case json_extract(new.data, '$.kind')
         when 'task-result' then coalesce(json_extract(new.data, '$.title'), '') || char(10) || coalesce(json_extract(new.data, '$.text'), '')
         else coalesce(json_extract(new.data, '$.text'), '') end
     );
   end;
   create trigger entries_out_of_chat_text after delete on entries begin
     delete from chat_text where transcript_id = old.transcript_id and seq = old.seq;
   end;
   create trigger deleted_out_of_chat_text after insert on deleted begin
     delete from chat_text where transcript_id = new.transcript_id and seq = new.seq;
   end;
   insert into chat_text (transcript_id, seq, kind, at, text)
   select
     transcript_id,
     seq,
     json_extract(data, '$.kind'),
     coalesce(json_extract(data, '$.at'), 0),
     case json_extract(data, '$.kind')
       when 'task-result' then coalesce(json_extract(data, '$.title'), '') || char(10) || coalesce(json_extract(data, '$.text'), '')
       else coalesce(json_extract(data, '$.text'), '') end
   from entries
   where case when json_valid(data) then json_extract(data, '$.kind') in ('user', 'bot', 'from-bot', 'routine', 'task-result') end
     and not exists (select 1 from tasks where tasks.id = entries.transcript_id)
     and not exists (select 1 from deleted where deleted.transcript_id = entries.transcript_id and deleted.seq = entries.seq);`,
  'alter table tasks add column pending_result text;',
  `alter table tasks add column requested_by any as (case when json_valid(data) then json_extract(data, '$.requestedBy') end);
   alter table tasks add column unfinished integer as (case when json_valid(data) then json_extract(data, '$.status') in ('waiting', 'running') end);
   alter table tasks add column created_at any as (case when json_valid(data) then json_extract(data, '$.createdAt') end);
   drop index if exists tasks_by_bot;
   create index tasks_by_bot on tasks(bot_id, unfinished desc, created_at desc);
   create index tasks_by_requester on tasks(requested_by, unfinished desc, created_at desc);
   create index active_tasks on tasks(unfinished) where unfinished = 1;

   alter table entries add column decision_input integer as (case when json_valid(data) then
     json_extract(data, '$.kind') in ('duty-answer', 'skill-answer', 'ask-ignored')
     or (json_extract(data, '$.kind') = 'user' and json_extract(data, '$.quote.seq') is not null)
     or (json_extract(data, '$.kind') = 'tool' and json_extract(data, '$.name') in ('install_skill', 'propose_duty', 'ask_user'))
   end);
   create index decision_inputs on entries(transcript_id, seq) where decision_input = 1;

   alter table entries add column used_skill text as (case when json_valid(data) then case
     when json_extract(data, '$.kind') = 'tool' and json_extract(data, '$.name') = 'use_skill'
       and json_type(data, '$.output.used') = 'text'
       and json_type(data, '$.at') in ('integer', 'real') and json_extract(data, '$.at') between -9007199254740991 and 9007199254740991
       and json_type(data, '$.seq') in ('integer', 'real')
       and json_extract(data, '$.seq') between 1 and 9007199254740991
     then json_extract(data, '$.output.used') end end);
   create index skill_uses on entries(used_skill, transcript_id, json_extract(data, '$.at')) where used_skill is not null;`,
  `insert into kv(key, value)
   select 'legacyReplyThrough:' || transcript_id, cast(max(seq) as text)
   from chat_text where kind = 'user' group by transcript_id;`,
  'create table queued (id integer primary key, bot_id text not null, run_id text not null, data text not null) strict;',
  `create table collaborations (
     id text primary key, data text not null check(json_valid(data)),
     sender text as (json_extract(data,'$.from')),
     recipient text as (json_extract(data,'$.to')),
     task_id text unique as (json_extract(data,'$.taskId')),
     kind text as (json_extract(data,'$.kind')),
     status text as (json_extract(data,'$.status')),
     updated_at integer as (json_extract(data,'$.updatedAt'))
   ) strict;
   create index collaborations_from on collaborations(sender, updated_at desc);
   create index collaborations_to on collaborations(recipient, updated_at desc);
   create index collaborations_active on collaborations(kind, status);`,
]

export function migrate(db: DatabaseSync) {
  const version = checkVersion(db)
  for (const [index, sql] of MIGRATIONS.entries()) {
    if (index < version) continue
    db.exec('begin')
    try {
      db.exec(sql)
      db.exec(`pragma user_version = ${index + 1}`)
      db.exec('commit')
    } catch (error) {
      db.exec('rollback')
      throw error
    }
  }
}

export function checkVersion(db: DatabaseSync): number {
  const version = Number(db.prepare('pragma user_version').get()?.user_version)
  if (version > MIGRATIONS.length) throw new Error(strings().harness.store.newerVersion)
  return version
}

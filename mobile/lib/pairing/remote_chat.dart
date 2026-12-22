import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/chat/draft_field.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/devices/device_menu.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/connect_page.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';
import 'package:new_bot_mobile/pairing/session.dart';
import 'package:new_bot_mobile/theme.dart';

class RemoteChat extends StatefulWidget {
  const RemoteChat({
    super.key,
    required this.link,
    required this.bot,
    required this.device,
    required this.devices,
  });
  final ComputerLink link;
  final Device device;
  final Bot bot;
  final List<Device> devices;
  @override
  State<RemoteChat> createState() => _RemoteChatState();
}

class _RemoteChatState extends State<RemoteChat> {
  ComputerLink get link => widget.link;
  String get id => widget.bot.id;
  Message? quote;
  bool failed = false;
  bool can(String permission) =>
      (permission != 'send' || link.session?.recipient != null) &&
      link.session?.permissions.contains(permission) == true;

  Future<void> _perform(Future<void> Function() operation) async {
    if (link.acting) return;
    try {
      await operation();
      if (mounted) {
        setState(() {
          failed = false;
          quote = null;
        });
      }
    } on Exception {
      if (mounted) setState(() => failed = true);
    }
  }

  Future<void> _act(Map<String, Object> action) async {
    if (await link.act({'botId': id, ...action}) is! Accepted) {
      throw Problem.invalid;
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    final thread = widget.device.thread(widget.bot);
    return ListenableBuilder(
      listenable: link,
      builder: (context, child) {
        final data = link.session?.threads[id];
        final citation = quote;
        final messages = data?.messages ?? const <Message>[];
        final selected = citation != null && messages.contains(citation)
            ? citation
            : null;
        return CupertinoPageScaffold(
          navigationBar: CupertinoNavigationBar(
            middle: DeviceMenu(
              devices: widget.devices,
              current: widget.device,
              onChanged: (device) => Navigator.pop(context, device),
              child: Text(
                '${link.names[id] ?? strings.offline} · ${widget.device.label(strings)}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Font.name,
              ),
            ),
          ),
          child: SafeArea(
            child: LayoutBuilder(
              builder: (context, constraints) => Column(
                children: [
                  Expanded(
                    child: data == null
                        ? Center(
                            child: Text(
                              (link.problem ?? Problem.offline).label(strings),
                              textAlign: TextAlign.center,
                            ),
                          )
                        : ListView(
                            reverse: true,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 16,
                              vertical: 8,
                            ),
                            children: [
                              if (data.reply case final reply?) ...[
                                if (can('stopReply'))
                                  CupertinoButton(
                                    onPressed: () => _stop({
                                      'kind': 'stopReply',
                                      'runId': reply.id,
                                    }),
                                    child: Text(strings.stop),
                                  ),
                                Text(
                                  reply.text.isEmpty
                                      ? strings.localBusy
                                      : reply.text,
                                  style: Font.body,
                                ),
                              ],
                              for (final question in data.questions)
                                _question(question, strings),
                              for (final task in data.tasks)
                                TaskProgress(
                                  task: task,
                                  onStop: can('stopTask')
                                      ? () => _stop({
                                          'kind': 'stopTask',
                                          'taskId': task.id,
                                        })
                                      : null,
                                ),
                              for (final message in messages.reversed)
                                Align(
                                  alignment: message.isUser
                                      ? Alignment.centerRight
                                      : Alignment.centerLeft,
                                  child: Container(
                                    margin: const EdgeInsets.symmetric(
                                      vertical: 5,
                                    ),
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 14,
                                      vertical: 10,
                                    ),
                                    constraints: BoxConstraints(
                                      maxWidth:
                                          MediaQuery.sizeOf(context).width *
                                          .82,
                                    ),
                                    decoration: BoxDecoration(
                                      color:
                                          (message.isUser
                                                  ? Palette.ink
                                                  : Palette.bubble)
                                              .resolveFrom(context),
                                      borderRadius: cardRadius,
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          message.text,
                                          style: Font.body.copyWith(
                                            color:
                                                (message.isUser
                                                        ? Palette.surface
                                                        : Palette.ink)
                                                    .resolveFrom(context),
                                          ),
                                        ),
                                        if (can('send'))
                                          CupertinoButton(
                                            padding: EdgeInsets.zero,
                                            onPressed: () =>
                                                setState(() => quote = message),
                                            child: Text(
                                              strings.quote,
                                              style: Font.preview.copyWith(
                                                color:
                                                    (message.isUser
                                                            ? Palette.surface
                                                            : Palette.accent)
                                                        .resolveFrom(context),
                                              ),
                                            ),
                                          ),
                                      ],
                                    ),
                                  ),
                                ),
                              Text(strings.remoteHelp, style: Font.preview),
                            ],
                          ),
                  ),
                  if (selected != null)
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            selected.text,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        CupertinoButton(
                          onPressed: () => setState(() => quote = null),
                          child: Text(strings.cancel),
                        ),
                      ],
                    ),
                  if (link.session?.recipient case final String address
                      when can('send'))
                    Text(
                      address,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Font.preview,
                    ),
                  if (data != null && can('send'))
                    ConstrainedBox(
                      constraints: DraftField.constraintsFor(constraints),
                      child: DraftField(
                        status: failed ? strings.remoteFailure : null,
                        thread: thread,
                        botName: widget.bot.name,
                        onChanged: (text) {
                          try {
                            link.edit(id, text);
                          } on Exception {
                            setState(() => failed = true);
                          }
                        },
                        actions: [
                          CupertinoButton(
                            padding: EdgeInsets.zero,
                            onPressed: link.acting
                                ? null
                                : () => _perform(
                                    () => link.send(
                                      id,
                                      quote: selected?.sequence,
                                    ),
                                  ),
                            child: Icon(
                              CupertinoIcons.arrow_up_circle_fill,
                              size: 32,
                              semanticLabel: strings.generate,
                            ),
                          ),
                        ],
                      ),
                    )
                  else if (data != null || failed)
                    ConstrainedBox(
                      constraints: DraftField.constraintsFor(constraints),
                      child: SingleChildScrollView(
                        child: Text(
                          failed ? strings.remoteFailure : strings.remoteRead,
                          style: Font.preview,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _question(Question question, Strings strings) => Column(
    children: [
      Text(question.text, style: Font.name),
      if (can('decide'))
        Wrap(
          children: [
            if (can('send'))
              for (final answer in question.answers)
                CupertinoButton(
                  onPressed: () => _perform(
                    () => link.send(id, question: question, answer: answer),
                  ),
                  child: Text(answer),
                ),
            CupertinoButton(
              onPressed: () => _perform(
                () => _act({
                  'kind': 'ignore',
                  'seq': question.seq,
                  'at': question.at,
                }),
              ),
              child: Text(strings.ignore),
            ),
          ],
        ),
    ],
  );

  Future<void> _stop(Map<String, Object> action) async {
    if (await confirmStop(context) && mounted) {
      await _perform(() => _act(action));
    }
  }
}

Future<bool> confirmStop(BuildContext context) async {
  final strings = Strings.of(context);
  return await showCupertinoDialog<bool>(
        context: context,
        builder: (context) => CupertinoAlertDialog(
          title: Text(strings.stopConfirm),
          actions: [
            CupertinoDialogAction(
              onPressed: () => Navigator.pop(context, false),
              child: Text(strings.cancel),
            ),
            CupertinoDialogAction(
              isDestructiveAction: true,
              onPressed: () => Navigator.pop(context, true),
              child: Text(strings.stop),
            ),
          ],
        ),
      ) ??
      false;
}

class TaskProgress extends StatelessWidget {
  const TaskProgress({super.key, required this.task, this.onStop});
  final Progress task;
  final VoidCallback? onStop;
  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    final active = task.status == 'waiting' || task.status == 'running';
    final status = task.stopping && active
        ? strings.remoteStopping
        : switch (task.status) {
            'waiting' => strings.remoteWaiting,
            'running' => strings.remoteRunning,
            'done' => strings.remoteDone,
            'failed' => strings.remoteFailed,
            'stopped' => strings.remoteStopped,
            _ => strings.remoteInterrupted,
          };
    return Container(
      decoration: BoxDecoration(
        color: Palette.surface.resolveFrom(context),
        borderRadius: cardRadius,
      ),
      padding: const EdgeInsets.all(12),
      margin: const EdgeInsets.symmetric(vertical: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(task.title, style: Font.name),
          Row(
            children: [
              Expanded(
                child: Text(
                  [
                    status,
                    if (task.step > 0) strings.progressStep(task.step),
                  ].join(' · '),
                  style: Font.preview,
                ),
              ),
              if (active && !task.stopping && onStop != null)
                CupertinoButton(onPressed: onStop, child: Text(strings.stop)),
            ],
          ),
          if (task.result case final text?) Text(text, style: Font.body),
        ],
      ),
    );
  }
}

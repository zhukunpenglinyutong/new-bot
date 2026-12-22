import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/demo/generated/demo_strings.dart';
import 'package:new_bot_mobile/devices/bot_list.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/theme.dart';

class Demo extends StatefulWidget {
  const Demo({super.key});

  @override
  State<Demo> createState() => _DemoState();
}

class _DemoState extends State<Demo> {
  late final first = Device.computer(
    id: 'a',
    name: DemoStrings.of(context).computerA,
  );
  late final second = Device.computer(
    id: 'b',
    name: DemoStrings.of(context).computerB,
  );
  late Connection connection;
  Timer? delay;
  final phase = ValueNotifier(_Phase.ready);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (second.isOnline) return;
    final strings = DemoStrings.of(context);
    connection = first.connect();
    first.thread(Bot.chief).open();
    connection.receiver(Bot.chief)(_message(1, strings.firstNote));
    first.thread(Bot.chief).close();

    final receive = second.connect().receiver(Bot.chief);
    second.thread(Bot.chief).open();
    final answers = [strings.design, strings.research, strings.development];
    for (var index = 0; index < 24; index++) {
      receive(
        _message(index * 2 + 1, strings.question(index + 1), isUser: true),
      );
      receive(_message(index * 2 + 2, answers[index % answers.length]));
    }
    second.thread(Bot.chief).close();
  }

  Message _message(int sequence, String text, {bool isUser = false}) =>
      (id: 'm$sequence', sequence: sequence, text: text, isUser: isUser);

  void _simulate() {
    final strings = DemoStrings.of(context);
    final original = connection;
    final receive = original.receiver(Bot.chief);
    final next = first.thread(Bot.chief).history.length + 1;
    if (phase.value == _Phase.offline) {
      connection = first.connect();
      receive(_message(next, strings.stale));
      original.disconnect();
      phase.value = _Phase.ready;
      return;
    }
    phase.value = _Phase.waiting;
    delay = Timer(const Duration(seconds: 2), () {
      final message = _message(next, strings.delayed(next));
      receive(message);
      receive(message);
      original.disconnect();
      phase.value = _Phase.offline;
    });
  }

  @override
  void dispose() {
    delay?.cancel();
    phase.dispose();
    first.dispose();
    second.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => BotList(
    computers: [first, second],
    action: ValueListenableBuilder(
      valueListenable: phase,
      builder: (context, value, child) {
        final strings = DemoStrings.of(context);
        final accent = Palette.accent.resolveFrom(context);
        return Semantics(
          hint: value == _Phase.ready ? strings.simulate : null,
          liveRegion: true,
          child: CupertinoButton(
            padding: EdgeInsets.zero,
            onPressed: value == _Phase.waiting ? null : _simulate,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              constraints: BoxConstraints(
                maxWidth: MediaQuery.sizeOf(context).width * .4,
              ),
              decoration: BoxDecoration(
                color: accent.withValues(alpha: .09),
                borderRadius: cardRadius,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(value.icon, size: 11, color: accent),
                      const SizedBox(width: 4),
                      Flexible(
                        child: Text(
                          strings.label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Font.detail.copyWith(
                            color: accent,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                  IndexedStack(
                    index: value.index,
                    alignment: Alignment.center,
                    children: [
                      for (final phase in _Phase.values)
                        Text(
                          phase.title(strings),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          textAlign: TextAlign.center,
                          style: Font.detail.copyWith(color: accent),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        );
      },
    ),
  );
}

enum _Phase {
  ready(CupertinoIcons.play_fill),
  waiting(CupertinoIcons.clock),
  offline(CupertinoIcons.arrow_clockwise);

  const _Phase(this.icon);
  final IconData icon;

  String title(DemoStrings strings) => switch (this) {
    ready => strings.delay,
    waiting => strings.waiting,
    offline => strings.reconnect,
  };
}

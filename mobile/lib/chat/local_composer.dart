import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/chat/draft_field.dart';
import 'package:new_bot_mobile/devices/bot_avatar.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/runtime/phone_runtime.dart';
import 'package:new_bot_mobile/theme.dart';

class LocalComposer extends StatelessWidget {
  const LocalComposer({super.key, required this.runtime, required this.bot});
  final PhoneRuntime runtime;
  final Bot bot;

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    final thread = runtime.phone.thread(bot);
    final running = runtime.active == bot.id;
    final failure = runtime.failureBot == bot.id ? runtime.failure : null;
    final status = switch (failure) {
      LocalFailure.permission => strings.localDisabled,
      LocalFailure.unavailable => strings.localUnavailable,
      LocalFailure.tooLong => strings.localLong,
      LocalFailure.interrupted => strings.localStopped,
      LocalFailure.storage => strings.localError,
      null => runtime.active != null ? strings.localBusy : null,
    };
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (status != null)
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 18),
              child: Semantics(
                liveRegion: true,
                child: Text(status, style: Font.preview),
              ),
            ),
          ),
        Row(
          children: [
            Expanded(
              child: DraftField(
                thread: thread,
                botName: bot.label(strings),
                onChanged: (text) => runtime.edit(bot.id, text),
              ),
            ),
            if (running)
              CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: runtime.stop,
                child: Icon(
                  CupertinoIcons.stop_circle_fill,
                  semanticLabel: strings.stop,
                ),
              )
            else ...[
              CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: runtime.active == null
                    ? () => runtime.send(bot.id, task: true)
                    : null,
                child: Icon(
                  CupertinoIcons.checkmark_rectangle,
                  semanticLabel: strings.shortTask,
                ),
              ),
              CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: runtime.active == null
                    ? () => runtime.send(bot.id)
                    : null,
                child: Icon(
                  CupertinoIcons.arrow_up_circle_fill,
                  size: 32,
                  semanticLabel: strings.generate,
                ),
              ),
            ],
            const SizedBox(width: 10),
          ],
        ),
      ],
    );
  }
}

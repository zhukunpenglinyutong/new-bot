import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/pairing/remote_chat.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/connect_page.dart';
import 'package:new_bot_mobile/theme.dart';

class SharedBots extends StatelessWidget {
  const SharedBots({
    super.key,
    required this.link,
    required this.devices,
    required this.onChanged,
  });
  final List<Device> devices;
  final ValueChanged<Device> onChanged;

  Future<void> _rename(BuildContext context) async {
    final strings = Strings.of(context);
    var input = link.computer?.name ?? '';
    final name = await showCupertinoDialog<String>(
      context: context,
      builder: (context) => CupertinoAlertDialog(
        title: Text(strings.rename),
        content: CupertinoTextField(
          placeholder: input,
          onChanged: (value) => input = value,
          maxLength: 40,
          autofocus: true,
        ),
        actions: [
          CupertinoDialogAction(
            onPressed: () => Navigator.pop(context),
            child: Text(strings.cancel),
          ),
          CupertinoDialogAction(
            onPressed: () => Navigator.pop(context, input),
            child: Text(strings.save),
          ),
        ],
      ),
    );
    if (name == null || !context.mounted) return;
    try {
      link.rename(name);
    } on Exception {
      await showCupertinoDialog<void>(
        context: context,
        builder: (context) => CupertinoAlertDialog(
          content: Text(strings.localError),
          actions: [
            CupertinoDialogAction(
              onPressed: () => Navigator.pop(context),
              child: Text(strings.done),
            ),
          ],
        ),
      );
    }
  }

  Future<void> _chat(BuildContext context, String id, String name) async {
    final device = link.computer;
    if (device == null) return;
    final bot = Bot(id, name);
    final thread = device.thread(bot)..open();
    final next = await Navigator.of(context).push(
      CupertinoPageRoute<Device>(
        builder: (_) =>
            RemoteChat(link: link, device: device, devices: devices, bot: bot),
      ),
    );
    if (!context.mounted) return;
    thread.close();
    if (next != null) onChanged(next);
  }

  final ComputerLink link;

  Future<void> _forget(BuildContext context) async {
    final strings = Strings.of(context);
    final confirmed = await showCupertinoDialog<bool>(
      context: context,
      builder: (context) => CupertinoAlertDialog(
        title: Text(strings.forget),
        content: Text(
          link.computer?.isOnline == true
              ? strings.forgetPrompt
              : strings.forgetOffline,
        ),
        actions: [
          CupertinoDialogAction(
            onPressed: () => Navigator.pop(context, false),
            child: Text(strings.cancel),
          ),
          CupertinoDialogAction(
            isDestructiveAction: true,
            onPressed: () => Navigator.pop(context, true),
            child: Text(strings.forget),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    final navigator = Navigator.of(context);
    final removed = await link.forget();
    if (!removed && navigator.mounted && link.computer == null) {
      await showCupertinoDialog<void>(
        context: navigator.context,
        builder: (context) => CupertinoAlertDialog(
          content: Text(strings.notConfirmed),
          actions: [
            CupertinoDialogAction(
              onPressed: () => Navigator.pop(context),
              child: Text(strings.done),
            ),
          ],
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    final readable = link.session?.permissions.contains("read") == true;
    final soft = Palette.soft.resolveFrom(context);
    return ListView(
      padding: const EdgeInsets.symmetric(vertical: 22, horizontal: 4),
      children: [
        Semantics(
          container: true,
          explicitChildNodes: true,
          child: Row(
            children: [
              Expanded(
                child: Text(
                  readable ? strings.remoteBots : strings.accessScope,
                  style: Font.name,
                ),
              ),
              CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: () => _rename(context),
                child: Icon(
                  CupertinoIcons.pencil,
                  semanticLabel: strings.rename,
                ),
              ),
              CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: link.busy ? null : () => _forget(context),
                child: Text(strings.forget, style: Font.preview),
              ),
            ],
          ),
        ),
        if (link.computer?.isOnline == true)
          Text(
            readable
                ? strings.remoteHelp
                : link.session == null
                ? strings.oldMac
                : strings.noAccess,
            style: Font.preview.copyWith(color: soft),
          ),
        const SizedBox(height: 16),
        if (link.problem case final problem?) ...[
          Text(problem.label(strings), style: Font.body),
          if (link.canReconnect)
            CupertinoButton(
              onPressed: link.busy ? null : link.reconnect,
              child: Text(strings.retry),
            ),
        ] else if (link.computer?.isOnline != true)
          Text(strings.connecting, style: Font.body)
        else if (link.names.isEmpty)
          Text(strings.noNames, style: Font.body)
        else
          for (final bot in link.names.entries)
            CupertinoButton(
              key: ValueKey(bot.key),
              onPressed: readable
                  ? () => _chat(context, bot.key, bot.value)
                  : null,
              padding: EdgeInsets.zero,
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 14),
                decoration: BoxDecoration(
                  border: Border(
                    bottom: BorderSide(
                      color: Palette.line.resolveFrom(context),
                    ),
                  ),
                ),
                child: Row(
                  children: [
                    Icon(
                      CupertinoIcons.person_crop_circle,
                      size: 30,
                      color: soft,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        bot.value,
                        style: Font.name.copyWith(
                          color: Palette.ink.resolveFrom(context),
                        ),
                      ),
                    ),
                    if (link.computer?.thread(Bot(bot.key, bot.value)).unread
                        case final count? when count > 0)
                      Text(strings.unread(count)),
                    if (readable)
                      const Icon(CupertinoIcons.chevron_forward, size: 16),
                  ],
                ),
              ),
            ),
      ],
    );
  }
}

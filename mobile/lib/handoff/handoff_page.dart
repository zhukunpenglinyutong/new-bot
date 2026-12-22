import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/handoff/handoffs.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/remote_chat.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';
import 'package:new_bot_mobile/theme.dart';

void openHandoff(
  BuildContext context,
  Handoffs service,
  String origin,
  String text, {
  bool repeat = false,
}) {
  Navigator.of(context).push(
    CupertinoPageRoute<void>(
      builder: (_) => _Confirmation(
        service: service,
        origin: origin,
        text: text,
        repeat: repeat,
      ),
    ),
  );
}

class _Confirmation extends StatefulWidget {
  const _Confirmation({
    required this.service,
    required this.origin,
    required this.text,
    required this.repeat,
  });
  final Handoffs service;
  final String origin;
  final String text;
  final bool repeat;
  @override
  State<_Confirmation> createState() => _ConfirmationState();
}

class _ConfirmationState extends State<_Confirmation> {
  final operation = operationId();
  late final input = TextEditingController(text: widget.text);
  Target? selected;
  bool sending = false;
  bool failed = false;

  @override
  void dispose() {
    input.dispose();
    super.dispose();
  }

  Future<void> _submit(Target target) async {
    if (sending) return;
    setState(() => sending = true);
    try {
      await widget.service.submit(operation, widget.origin, target, input.text);
      if (mounted) Navigator.pop(context);
    } on Exception {
      if (mounted) {
        setState(() {
          failed = true;
          sending = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    return CupertinoPageScaffold(
      navigationBar: CupertinoNavigationBar(middle: Text(strings.handoff)),
      child: SafeArea(
        child: ListenableBuilder(
          listenable: widget.service,
          builder: (context, child) {
            final targets = widget.service.targets;
            final target = selected;
            final valid =
                target != null &&
                targets.contains(target) &&
                input.text.trim().isNotEmpty &&
                input.text.length <= 2000;
            return ListView(
              padding: const EdgeInsets.all(18),
              children: [
                Text(strings.handoffTarget, style: Font.name),
                if (targets.isEmpty)
                  Text(strings.handoffOffline, style: Font.preview),
                for (final option in targets)
                  CupertinoButton(
                    padding: EdgeInsets.zero,
                    onPressed: sending
                        ? null
                        : () => setState(() => selected = option),
                    child: Row(
                      children: [
                        Icon(
                          option == target
                              ? CupertinoIcons.checkmark_circle_fill
                              : CupertinoIcons.circle,
                        ),
                        const SizedBox(width: 10),
                        Expanded(child: Text(option.label, style: Font.body)),
                      ],
                    ),
                  ),
                const SizedBox(height: 12),
                CupertinoTextField(
                  controller: input,
                  maxLength: 2000,
                  minLines: 4,
                  maxLines: 9,
                  enabled: !sending,
                  onChanged: (_) => setState(() {}),
                  padding: const EdgeInsets.all(12),
                ),
                const SizedBox(height: 12),
                if (widget.repeat) Text(strings.handoffNew, style: Font.name),
                Text(strings.handoffHelp, style: Font.preview),
                if (failed) Text(strings.remoteFailure, style: Font.body),
                const SizedBox(height: 16),
                CupertinoButton.filled(
                  onPressed: !sending && valid ? () => _submit(target) : null,
                  child: Text(strings.handoffSend),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class HandoffCard extends StatelessWidget {
  const HandoffCard({super.key, required this.service, required this.item});
  final Handoffs service;
  final Handoff item;

  Future<void> _retry(BuildContext context) async {
    final strings = Strings.of(context);
    final yes = await showCupertinoDialog<bool>(
      context: context,
      builder: (context) => CupertinoAlertDialog(
        title: Text(strings.handoffRetryHelp),
        content: Text([item.target.label, item.text].join('\n')),
        actions: [
          CupertinoDialogAction(
            onPressed: () => Navigator.pop(context),
            child: Text(strings.cancel),
          ),
          CupertinoDialogAction(
            onPressed: () => Navigator.pop(context, true),
            child: Text(strings.handoffRetry),
          ),
        ],
      ),
    );
    if (yes == true) await service.retry(item);
  }

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    final link = service.linkFor(item);
    final active = isPending(item);
    final missing = service.missing(item);
    final available = link != null && !link.acting && !service.busy(item);
    final canStop =
        available && link.session?.permissions.contains('stopTask') == true;
    return Container(
      decoration: BoxDecoration(
        color: Palette.bubble.resolveFrom(context),
        borderRadius: cardRadius,
      ),
      margin: const EdgeInsets.symmetric(vertical: 6),
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(item.target.label, style: Font.name),
          Text(item.text, style: Font.body),
          if (active) ...[
            if (link == null)
              Text(strings.handoffOffline, style: Font.preview)
            else if (missing)
              Text(strings.handoffMissing, style: Font.preview)
            else if (item.task == null)
              Text(strings.handoffCheck, style: Font.preview)
            else if (service.failed(item))
              Text(strings.handoffLast, style: Font.preview),
            if (item.requestedStop)
              Text(strings.handoffStop, style: Font.preview),
          ],
          if (item.task case final task?)
            TaskProgress(
              task: task,
              onStop: canStop && !missing
                  ? () async {
                      if (await confirmStop(context) && context.mounted) {
                        await service.stop(item);
                      }
                    }
                  : null,
            ),
          if (missing && item.task == null && available)
            CupertinoButton(
              onPressed: () => _retry(context),
              child: Text(strings.handoffRetry),
            ),
          if ((!active || missing || link == null) &&
              service.targets.isNotEmpty)
            CupertinoButton(
              padding: EdgeInsets.zero,
              onPressed: () => openHandoff(
                context,
                service,
                item.origin,
                item.text,
                repeat: true,
              ),
              child: Text(strings.handoffAgain),
            ),
        ],
      ),
    );
  }
}

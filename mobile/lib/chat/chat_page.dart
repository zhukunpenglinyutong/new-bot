import 'package:new_bot_mobile/handoff/handoff_page.dart';
import 'package:new_bot_mobile/handoff/handoffs.dart';
import 'package:new_bot_mobile/runtime/phone_scope.dart';
import 'package:new_bot_mobile/runtime/phone_settings.dart';
import 'package:new_bot_mobile/chat/local_composer.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/chat/draft_field.dart';
import 'package:new_bot_mobile/devices/bot_avatar.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/devices/device_menu.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/theme.dart';

class ChatPage extends StatelessWidget {
  const ChatPage({
    super.key,
    required this.devices,
    required this.device,
    required this.bot,
    required this.action,
    this.handoffs,
  });

  final List<Device> devices;
  final Device device;
  final Bot bot;
  final Widget? action;
  final Handoffs? handoffs;

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    final thread = device.thread(bot);
    final local = device.isLocal ? PhoneScope.of(context) : null;
    final partial = local?.active == bot.id ? local?.partial ?? '' : '';
    return CupertinoPageScaffold(
      child: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) => ListenableBuilder(
            listenable: Listenable.merge([thread, handoffs]),
            child: _header(context, strings),
            builder: (context, header) {
              final jobs = device.isLocal ? handoffs?.forBot(bot.id) : null;
              final empty =
                  thread.history.isEmpty &&
                  partial.isEmpty &&
                  (jobs == null || jobs.isEmpty);
              final notice = local == null
                  ? null
                  : LocalComposer.notice(local, bot, strings);
              return Column(
                children: [
                  ?header,
                  Container(
                    height: 1,
                    color: Palette.line.resolveFrom(context),
                  ),
                  Expanded(
                    child: empty
                        ? notice == null
                              ? _EmptyChat(bot: bot)
                              : Center(child: DraftNotice(notice))
                        : _History(
                            thread: thread,
                            partial: partial,
                            cards: [
                              if (handoffs case final service?
                                  when jobs != null)
                                for (final item in jobs)
                                  HandoffCard(
                                    key: ValueKey(item.operation),
                                    service: service,
                                    item: item,
                                  ),
                            ],
                          ),
                  ),
                  ConstrainedBox(
                    constraints: DraftField.constraintsFor(constraints),
                    child: local != null
                        ? LocalComposer(
                            runtime: local,
                            bot: bot,
                            status: empty ? null : notice,
                          )
                        : DraftField(
                            thread: thread,
                            botName: bot.label(strings),
                          ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }

  Widget _header(BuildContext context, Strings strings) {
    final local = device.isLocal ? PhoneScope.of(context) : null;
    final profile = local?.store.bots.singleWhere((row) => row.id == bot.id);
    final name = profile != null && profile.name.isNotEmpty
        ? profile.name
        : bot.label(strings);
    final ink = Palette.ink.resolveFrom(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      child: Row(
        children: [
          CupertinoButton(
            onPressed: () => Navigator.pop(context),
            padding: EdgeInsets.zero,
            child: Icon(
              CupertinoIcons.chevron_back,
              color: ink,
              semanticLabel: strings.back,
            ),
          ),
          Expanded(
            child: DeviceMenu(
              devices: devices,
              current: device,
              onChanged: (selected) => Navigator.pop(context, selected),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      BotAvatar(bot, size: 28),
                      const SizedBox(width: 4),
                      Flexible(
                        child: Text(
                          name,
                          style: Font.name.copyWith(color: ink),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),
                  ListenableBuilder(
                    listenable: device,
                    builder: (context, child) {
                      final label = device.label(strings);
                      final soft = Palette.soft.resolveFrom(context);
                      return Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(device.icon, size: 14, color: soft),
                          const SizedBox(width: 4),
                          Flexible(
                            child: Text(
                              device.isLocal || device.isOnline
                                  ? label
                                  : '$label · ${strings.offline}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Font.detail.copyWith(color: soft),
                            ),
                          ),
                          const SizedBox(width: 4),
                          Icon(
                            CupertinoIcons.chevron_down,
                            size: 12,
                            color: soft,
                          ),
                        ],
                      );
                    },
                  ),
                ],
              ),
            ),
          ),
          if (handoffs case final service? when local != null)
            ListenableBuilder(
              listenable: service,
              builder: (context, child) => service.targets.isEmpty
                  ? const SizedBox.shrink()
                  : CupertinoButton(
                      padding: EdgeInsets.zero,
                      onPressed: () {
                        final chat = device.thread(bot);
                        openHandoff(
                          context,
                          service,
                          bot.id,
                          chat.draft.isEmpty
                              ? chat.history.lastOrNull?.text ?? ''
                              : chat.draft,
                        );
                      },
                      child: Icon(
                        CupertinoIcons.desktopcomputer,
                        semanticLabel: strings.handoff,
                      ),
                    ),
            ),
          if (local != null)
            CupertinoButton(
              padding: EdgeInsets.zero,
              onPressed: () => Navigator.of(context).push(
                CupertinoPageRoute<void>(
                  builder: (_) => EditBot(
                    runtime: local,
                    profile: profile,
                    initialName: name,
                  ),
                ),
              ),
              child: Icon(
                CupertinoIcons.ellipsis_circle,
                semanticLabel: strings.editBot,
              ),
            )
          else
            action ?? const SizedBox(width: 44),
        ],
      ),
    );
  }
}

class _EmptyChat extends StatelessWidget {
  const _EmptyChat({required this.bot});
  final Bot bot;

  @override
  Widget build(BuildContext context) => Center(
    child: SingleChildScrollView(
      padding: const EdgeInsets.symmetric(horizontal: 34, vertical: 18),
      child: Column(
        children: [
          BotAvatar(bot, size: 80),
          const SizedBox(height: 16),
          Text(
            PhoneScope.of(context) == null
                ? Strings.of(context).draftHelp
                : Strings.of(context).localIntro,
            textAlign: TextAlign.center,
            style: Font.preview.copyWith(
              color: Palette.soft.resolveFrom(context),
            ),
          ),
        ],
      ),
    ),
  );
}

class _History extends StatefulWidget {
  const _History({
    required this.thread,
    required this.partial,
    required this.cards,
  });
  final List<Widget> cards;
  final String partial;
  final Thread thread;

  @override
  State<_History> createState() => _HistoryState();
}

class _HistoryState extends State<_History> {
  late final scroll = ScrollController(
    initialScrollOffset: widget.thread.scrollOffset,
    keepScrollOffset: false,
  )..addListener(_rememberOffset);

  void _rememberOffset() {
    if (!scroll.position.outOfRange) widget.thread.scrollOffset = scroll.offset;
  }

  @override
  void dispose() {
    scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final history = [
      ...widget.thread.history,
      if (widget.partial.isNotEmpty)
        (id: 'partial', sequence: -1, text: widget.partial, isUser: false),
    ];
    return ListView.builder(
      controller: scroll,
      reverse: true,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      itemCount: history.length + widget.cards.length,
      itemBuilder: (context, index) {
        if (index < widget.cards.length) return widget.cards[index];
        final message =
            history[history.length - 1 - index + widget.cards.length];
        return Align(
          key: ValueKey(message.id),
          alignment: message.isUser
              ? Alignment.centerRight
              : Alignment.centerLeft,
          child: Container(
            constraints: BoxConstraints(
              maxWidth: MediaQuery.sizeOf(context).width * .8,
            ),
            margin: const EdgeInsets.symmetric(vertical: 6),
            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 11),
            decoration: BoxDecoration(
              borderRadius: cardRadius,
              color: (message.isUser ? Palette.ink : Palette.bubble)
                  .resolveFrom(context),
            ),
            child: Text(
              message.text,
              style: Font.body.copyWith(
                color: (message.isUser ? Palette.canvas : Palette.ink)
                    .resolveFrom(context),
              ),
            ),
          ),
        );
      },
    );
  }
}

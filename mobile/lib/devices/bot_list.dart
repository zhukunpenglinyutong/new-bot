import 'package:new_bot_mobile/handoff/handoffs.dart';
import 'package:new_bot_mobile/runtime/phone_scope.dart';
import 'package:new_bot_mobile/runtime/phone_settings.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/chat/chat_page.dart';
import 'package:new_bot_mobile/devices/bot_avatar.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/devices/device_menu.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/connect_page.dart';
import 'package:new_bot_mobile/pairing/shared_bots.dart';
import 'package:new_bot_mobile/theme.dart';

class BotList extends StatefulWidget {
  const BotList({
    super.key,
    this.computers = const [],
    this.action,
    this.links = const [],
    this.handoffs,
  });

  final List<Device> computers;
  final Widget? action;
  final List<ComputerLink> links;
  final Handoffs? handoffs;

  @override
  State<BotList> createState() => _BotListState();
}

class _BotListState extends State<BotList> {
  late Device phone;
  bool ownsPhone = false;
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final local = PhoneScope.of(context);
    if (local != null) {
      phone = local.phone;
    } else if (!ownsPhone) {
      phone = Device.phone();
      ownsPhone = true;
    }
  }

  List<Device> get devices => [phone, ...widget.computers];
  late Device current = phone;

  @override
  void didUpdateWidget(BotList oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!devices.contains(current)) current = phone;
  }

  Future<void> _connect(ComputerLink link) async {
    final selected = await Navigator.of(context).push(
      CupertinoPageRoute<Device>(builder: (context) => ConnectPage(link: link)),
    );
    if (mounted && selected != null) _select(selected);
  }

  @override
  void dispose() {
    if (ownsPhone) phone.dispose();
    super.dispose();
  }

  Future<void> _open(Bot bot) async {
    final device = current;
    final thread = device.thread(bot)..open();
    final route = _ChatRoute(
      reduceMotion: MediaQuery.disableAnimationsOf(context),
      builder: (context) => ChatPage(
        handoffs: widget.handoffs,
        devices: devices,
        device: device,
        bot: bot,
        action: widget.action,
      ),
    );
    final selected = await Navigator.of(context).push(route);
    if (!mounted) return;
    thread.close();
    if (selected != null) _select(selected);
  }

  void _select(Device device) => setState(() => current = device);

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    final local = PhoneScope.of(context);
    final next = widget.links
        .where((item) => item.computer == null)
        .firstOrNull;
    final selected = widget.links
        .where((item) => item.computer == current)
        .firstOrNull;
    return CupertinoPageScaffold(
      child: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(4, 8, 4, 10),
                child: Row(
                  children: [
                    Expanded(
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        alignment: AlignmentDirectional.centerStart,
                        child: Text(strings.appName, style: Font.title),
                      ),
                    ),
                    ?widget.action,
                    if (local != null)
                      CupertinoButton(
                        padding: EdgeInsets.zero,
                        onPressed: () => Navigator.of(context).push(
                          CupertinoPageRoute<void>(
                            builder: (_) => PhoneSettings(runtime: local),
                          ),
                        ),
                        child: Icon(
                          CupertinoIcons.gear,
                          semanticLabel: strings.phoneSettings,
                        ),
                      ),
                    if (next case final link? when link.needsUnlock)
                      CupertinoButton(
                        padding: EdgeInsets.zero,
                        onPressed: link.busy ? null : link.restore,
                        child: Text(strings.retry),
                      )
                    else if (next case final link? when link.computer == null)
                      CupertinoButton(
                        padding: EdgeInsets.zero,
                        onPressed: link.busy ? null : () => _connect(link),
                        child: Icon(
                          CupertinoIcons.plus,
                          semanticLabel: strings.connectComputer,
                        ),
                      ),
                  ],
                ),
              ),
              if (next?.needsUnlock == true)
                Text(strings.storage, style: Font.preview),
              DeviceMenu(
                devices: devices,
                current: current,
                onChanged: _select,
                child: ListenableBuilder(
                  listenable: Listenable.merge(widget.computers),
                  builder: (context, child) => _DeviceSummary(
                    device: current,
                    onlineCount: widget.computers.isEmpty
                        ? null
                        : widget.computers
                              .where((item) => item.isOnline)
                              .length,
                  ),
                ),
              ),
              Expanded(
                child: switch (selected) {
                  final link? when current == link.computer => SharedBots(
                    link: link,
                    devices: devices,
                    onChanged: _select,
                  ),
                  _ => ListView(
                    key: ValueKey(current.id),
                    padding: const EdgeInsets.symmetric(vertical: 22),
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(left: 4, bottom: 4),
                        child: Semantics(
                          container: true,
                          explicitChildNodes: true,
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  strings.bots,
                                  style: Font.detail.copyWith(
                                    color: Palette.soft.resolveFrom(context),
                                  ),
                                ),
                              ),
                              if (local != null && current.isLocal)
                                CupertinoButton(
                                  padding: EdgeInsets.zero,
                                  onPressed: () => Navigator.of(context).push(
                                    CupertinoPageRoute<void>(
                                      builder: (_) => EditBot(runtime: local),
                                    ),
                                  ),
                                  child: Icon(
                                    CupertinoIcons.person_add,
                                    semanticLabel: strings.createBot,
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ),
                      for (final bot in local?.bots ?? Bot.values)
                        _BotRow(
                          bot: bot,
                          thread: current.thread(bot),
                          onOpen: () => _open(bot),
                        ),
                    ],
                  ),
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ChatRoute extends CupertinoPageRoute<Device> {
  _ChatRoute({required this.reduceMotion, required super.builder});
  final bool reduceMotion;

  @override
  bool canTransitionFrom(TransitionRoute<dynamic> previousRoute) =>
      !reduceMotion && super.canTransitionFrom(previousRoute);

  @override
  Widget buildTransitions(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    if (!reduceMotion) {
      return super.buildTransitions(
        context,
        animation,
        secondaryAnimation,
        child,
      );
    }
    return super.buildTransitions(
      context,
      kAlwaysCompleteAnimation,
      kAlwaysDismissedAnimation,
      FadeTransition(opacity: animation, child: child),
    );
  }
}

class _DeviceSummary extends StatelessWidget {
  const _DeviceSummary({required this.device, required this.onlineCount});
  final Device device;
  final int? onlineCount;

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    final ink = Palette.ink.resolveFrom(context);
    final isOffline = !device.isLocal && !device.isOnline;
    final summary = switch (onlineCount) {
      null => strings.local,
      _ when isOffline => strings.offline,
      final count => strings.onlineCount(count),
    };
    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: Palette.surface.resolveFrom(context),
        border: Border.all(color: Palette.line.resolveFrom(context)),
        borderRadius: cardRadius,
        boxShadow: cardShadow,
      ),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        children: [
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(device.icon, size: 19, color: ink),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  device.label(strings),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: Font.name.copyWith(color: ink),
                ),
              ),
              const SizedBox(width: 6),
              Icon(CupertinoIcons.chevron_down, size: 13, color: ink),
            ],
          ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (!isOffline && (onlineCount ?? 0) > 0) ...[
                Icon(
                  CupertinoIcons.circle_fill,
                  size: 7,
                  color: Palette.online.resolveFrom(context),
                ),
                const SizedBox(width: 6),
              ],
              Flexible(
                child: Text(
                  summary,
                  textAlign: TextAlign.end,
                  style: Font.detail.copyWith(
                    color: Palette.soft.resolveFrom(context),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _BotRow extends StatelessWidget {
  const _BotRow({
    required this.bot,
    required this.thread,
    required this.onOpen,
  });
  final Bot bot;
  final Thread thread;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: thread,
    builder: (context, child) {
      final strings = Strings.of(context);
      final preview = thread.draft.isNotEmpty
          ? strings.draftPreview(thread.draft)
          : thread.history.lastOrNull?.text;
      return CupertinoButton(
        padding: EdgeInsets.zero,
        onPressed: onOpen,
        child: Row(
          children: [
            BotAvatar(bot, size: 50),
            const SizedBox(width: 10),
            Expanded(
              child: Container(
                constraints: const BoxConstraints(minHeight: 74),
                padding: const EdgeInsets.symmetric(vertical: 12),
                decoration: BoxDecoration(
                  border: Border(
                    bottom: BorderSide(
                      color: Palette.line.resolveFrom(context),
                    ),
                  ),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            bot.label(strings),
                            style: Font.name.copyWith(
                              color: Palette.ink.resolveFrom(context),
                            ),
                          ),
                          if (preview != null) ...[
                            const SizedBox(height: 5),
                            Text(
                              preview,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Font.preview.copyWith(
                                color: Palette.soft.resolveFrom(context),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    if (thread.unread > 0)
                      Container(
                        margin: const EdgeInsets.only(left: 8),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: Palette.accent.resolveFrom(context),
                          borderRadius: pillRadius,
                        ),
                        child: Text(
                          '${thread.unread}',
                          semanticsLabel: strings.unread(thread.unread),
                          style: Font.detail.copyWith(
                            color: Palette.surface.resolveFrom(context),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
      );
    },
  );
}

import 'dart:math' as math;

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:intl/intl.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/theme.dart';

class DeviceMenu extends StatelessWidget {
  const DeviceMenu({
    super.key,
    required this.devices,
    required this.current,
    required this.onChanged,
    required this.child,
  });

  final List<Device> devices;
  final Device current;
  final ValueChanged<Device> onChanged;
  final Widget child;

  @override
  Widget build(BuildContext context) => Semantics(
    hint: Strings.of(context).switchDevice,
    child: CupertinoButton(
      padding: EdgeInsets.zero,
      onPressed: () => _choose(context),
      child: child,
    ),
  );

  Future<void> _choose(BuildContext context) async {
    final anchor = context.findRenderObject();
    if (anchor is! RenderBox) return;
    final top =
        anchor.localToGlobal(anchor.size.bottomLeft(Offset.zero)).dy + 6;
    final selected = await showGeneralDialog<Device>(
      context: context,
      barrierDismissible: true,
      barrierLabel: Strings.of(context).back,
      barrierColor: overlayColor,
      transitionDuration: menuDuration,
      pageBuilder: (context, animation, secondary) =>
          _DeviceChoices(devices: devices, current: current, top: top),
      transitionBuilder: (context, animation, secondary, child) {
        final eased = animation.drive(CurveTween(curve: menuCurve));
        return FadeTransition(
          opacity: eased,
          child: MediaQuery.disableAnimationsOf(context)
              ? child
              : ScaleTransition(
                  alignment: Alignment.topCenter,
                  scale: Tween(begin: .97, end: 1.0).animate(eased),
                  child: child,
                ),
        );
      },
    );
    if (context.mounted && selected != null && selected.id != current.id) {
      onChanged(selected);
    }
  }
}

class _DeviceChoices extends StatelessWidget {
  const _DeviceChoices({
    required this.devices,
    required this.current,
    required this.top,
  });

  final List<Device> devices;
  final Device current;
  final double top;

  @override
  Widget build(BuildContext context) {
    final padding = MediaQuery.paddingOf(context);
    final available = MediaQuery.sizeOf(context).height - padding.vertical;
    return SafeArea(
      minimum: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      child: Padding(
        padding: EdgeInsets.only(
          top: math.min(top - padding.top, available / 2).clamp(0.0, available),
        ),
        child: Align(
          alignment: Alignment.topCenter,
          child: Container(
            constraints: const BoxConstraints(maxWidth: 460),
            decoration: BoxDecoration(
              color: Palette.surface.resolveFrom(context),
              borderRadius: pillRadius,
              boxShadow: menuShadow,
            ),
            child: Semantics(
              namesRoute: true,
              label: Strings.of(context).switchDevice,
              child: ListView(
                shrinkWrap: true,
                padding: const EdgeInsets.all(8),
                children: [
                  for (final device in devices)
                    ListenableBuilder(
                      listenable: device,
                      builder: (context, child) => _DeviceRow(
                        device: device,
                        isSelected: device.id == current.id,
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DeviceRow extends StatelessWidget {
  const _DeviceRow({required this.device, required this.isSelected});
  final Device device;
  final bool isSelected;

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    final accent = Palette.accent.resolveFrom(context);
    final ink = Palette.ink.resolveFrom(context);
    final status = [
      device.status(strings),
      if (device.running + device.decisions > 0)
        strings.deviceWork(device.running, device.decisions),
      if (device.unread > 0) strings.unread(device.unread),
      if (device.lastSynced case final DateTime synced when !device.isOnline)
        strings.lastSynced(
          DateFormat.Md(strings.localeName)
              .add_Hm()
              .format(synced.add(const Duration(hours: 8))),
        ),
    ];
    return Semantics(
      selected: isSelected,
      child: CupertinoButton(
        onPressed: () => Navigator.pop(context, device),
        color: isSelected ? accent.withValues(alpha: .09) : null,
        borderRadius: cardRadius,
        padding: const EdgeInsets.all(10),
        child: Row(
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                color: (isSelected ? Palette.surface : Palette.bubble)
                    .resolveFrom(context),
                borderRadius: cardRadius,
              ),
              child: Icon(
                device.icon,
                color: isSelected ? accent : ink,
                size: 21,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    device.label(strings),
                    style: Font.name.copyWith(color: ink),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    status.join(' · '),
                    style: Font.detail.copyWith(
                      color: Palette.soft.resolveFrom(context),
                    ),
                  ),
                ],
              ),
            ),
            if (isSelected)
              Icon(CupertinoIcons.checkmark, color: accent, size: 20),
          ],
        ),
      ),
    );
  }
}

extension DeviceLabel on Device {
  String label(Strings strings) =>
      isLocal ? strings.phone : name ?? strings.mac(id.substring(0, 6));
  String status(Strings strings) {
    if (isLocal) return strings.independent;
    return isOnline ? strings.online : strings.offline;
  }

  IconData get icon => isLocal
      ? CupertinoIcons.device_phone_portrait
      : CupertinoIcons.device_laptop;
}

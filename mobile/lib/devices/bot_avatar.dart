import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/generated/strings.dart';

extension BotLabel on Bot {
  String label(Strings strings) => name.isNotEmpty
      ? name
      : switch (id) {
          'chief' => strings.chief,
          _ => strings.secretary,
        };
}

class BotAvatar extends StatelessWidget {
  const BotAvatar(this.bot, {super.key, required this.size});

  final Bot bot;
  final double size;

  @override
  Widget build(BuildContext context) => CustomPaint(
    size: Size.square(size),
    painter: _BotPainter(bot, CupertinoTheme.brightnessOf(context)),
  );
}

class _BotPainter extends CustomPainter {
  _BotPainter(this.bot, this.brightness);

  final Bot bot;
  final Brightness brightness;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 100);
    final isChief = bot.id == Bot.chief.id;
    final body = Paint()
      ..color = switch (bot.id) {
        'chief' =>
          brightness == Brightness.dark
              ? const Color(0xff515159)
              : const Color(0xff1e1e22),
        _ => const Color(0xfff0468c),
      };
    final feet = Paint()
      ..color = brightness == Brightness.dark
          ? const Color(0xffaaaaaf)
          : const Color(0xff1e1e22);
    for (final left in [32.0, 58.0]) {
      canvas.drawRRect(
        RRect.fromLTRBR(left, 79, left + 10, 96, const Radius.circular(5)),
        feet,
      );
    }
    switch (bot.id) {
      case 'chief':
        canvas.drawRRect(
          RRect.fromLTRBR(14, 20, 86, 88, const Radius.circular(18)),
          body,
        );
        _crown(canvas);
      default:
        for (final center in const [
          Offset(34, 36),
          Offset(66, 36),
          Offset(34, 68),
          Offset(66, 68),
          Offset(50, 52),
        ]) {
          canvas.drawCircle(center, 22, body);
        }
    }
    for (final side in [-1, 1]) {
      final center = Offset(
        50.0 + side * (isChief ? 14 : 9),
        isChief ? 54 : 50,
      );
      canvas.drawCircle(
        center,
        isChief ? 11 : 8,
        Paint()..color = CupertinoColors.white,
      );
      canvas.drawCircle(
        center.translate(isChief ? 6.8 : 0, 0),
        isChief ? 7 : 4,
        Paint()..color = const Color(0xff111111),
      );
      canvas.drawOval(
        Rect.fromCenter(
          center: center.translate(side * 4, isChief ? 16 : 12),
          width: 10,
          height: 5,
        ),
        Paint()
          ..color = isChief ? const Color(0xb3ff8fa8) : const Color(0x55ffffff),
      );
    }
  }

  void _crown(Canvas canvas) {
    canvas.save();
    canvas.translate(50, 25);
    canvas.rotate(-.14);
    final gold = Paint()..color = const Color(0xfff5c542);
    canvas.drawPath(
      Path()
        ..moveTo(-23, 0)
        ..lineTo(-26, -18)
        ..lineTo(-13, -7)
        ..lineTo(-13, -14)
        ..lineTo(0, -22)
        ..lineTo(13, -14)
        ..lineTo(13, -7)
        ..lineTo(26, -18)
        ..lineTo(23, 0)
        ..close(),
      gold,
    );
    canvas.drawRRect(
      RRect.fromLTRBR(-25, -5, 25, 3, const Radius.circular(3)),
      Paint()..color = const Color(0xffe0a92a),
    );
    for (final point in const [
      Offset(-26, -18),
      Offset(-13, -14),
      Offset(0, -22),
      Offset(13, -14),
      Offset(26, -18),
    ]) {
      canvas.drawCircle(point, 4, Paint()..color = const Color(0xffff6b6b));
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_BotPainter oldDelegate) =>
      bot != oldDelegate.bot || brightness != oldDelegate.brightness;
}

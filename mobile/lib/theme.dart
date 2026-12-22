import 'package:cupertino_ui/cupertino_ui.dart';

abstract final class Palette {
  static const canvas = CupertinoDynamicColor.withBrightness(
    color: Color(0xfffafafa),
    darkColor: Color(0xff1c1c1c),
  );
  static const surface = CupertinoDynamicColor.withBrightness(
    color: Color(0xffffffff),
    darkColor: Color(0xff262626),
  );
  static const bubble = CupertinoDynamicColor.withBrightness(
    color: Color(0xfff0f0f0),
    darkColor: Color(0xff2c2c2c),
  );
  static const ink = CupertinoDynamicColor.withBrightness(
    color: Color(0xff1a1a1a),
    darkColor: Color(0xffececec),
  );
  static const soft = CupertinoDynamicColor.withBrightness(
    color: Color(0xff666666),
    darkColor: Color(0xffa8a8a8),
  );
  static const line = CupertinoDynamicColor.withBrightness(
    color: Color(0xffececec),
    darkColor: Color(0xff333333),
  );
  static const accent = CupertinoDynamicColor.withBrightness(
    color: Color(0xff2f6fed),
    darkColor: Color(0xff78a7ff),
  );
  static const online = CupertinoDynamicColor.withBrightness(
    color: Color(0xff1baf7a),
    darkColor: Color(0xff22c08a),
  );
}

abstract final class Font {
  static const title = TextStyle(
    fontSize: 28,
    fontWeight: FontWeight.w700,
    letterSpacing: -1,
  );
  static const name = TextStyle(fontSize: 16, fontWeight: FontWeight.w600);
  static const body = TextStyle(fontSize: 16, height: 1.42);
  static const preview = TextStyle(fontSize: 14);
  static const detail = TextStyle(fontSize: 13);
}

const cardRadius = BorderRadius.all(Radius.circular(16));
const pillRadius = BorderRadius.all(Radius.circular(24));
const cardShadow = [
  BoxShadow(color: Color(0x0c000000), blurRadius: 5, offset: Offset(0, 2)),
];
const menuShadow = [
  BoxShadow(color: Color(0x26000000), blurRadius: 24, offset: Offset(0, 8)),
];
const overlayColor = Color(0x33000000);
const menuDuration = Duration(milliseconds: 180);
const menuCurve = Cubic(.165, .84, .44, 1);

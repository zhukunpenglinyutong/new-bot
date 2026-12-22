import 'package:flutter/widgets.dart';
import 'package:new_bot_mobile/runtime/phone_runtime.dart';

class PhoneScope extends InheritedNotifier<PhoneRuntime> {
  const PhoneScope({
    super.key,
    required PhoneRuntime runtime,
    required super.child,
  }) : super(notifier: runtime);
  static PhoneRuntime? of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<PhoneScope>()?.notifier;
}

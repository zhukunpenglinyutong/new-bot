import 'dart:convert';
import 'dart:io';

void main() {
  permissions();
  generate('mobile', 'lib/generated', 'Strings', 'strings.dart');
  generate(
    'mobileDemo',
    'lib/demo/generated',
    'DemoStrings',
    'demo_strings.dart',
  );
}

void generate(String domain, String output, String type, String filename) {
  final inputs = Directory('.dart_tool/l10n/$domain')
    ..createSync(recursive: true);
  final signatures = <String, String>{};
  for (final language in ['en', 'zh']) {
    final file = File('../shared/strings/$language/$domain.arb');
    final resources = jsonDecode(file.readAsStringSync());
    if (resources is! Map<String, dynamic>) throw FormatException(file.path);
    final keys = resources.keys.where((key) => !key.startsWith('@')).toList()
      ..sort();
    final current = <String, String>{};
    for (final key in keys) {
      final value = resources[key];
      if (value is! String || value.trim().isEmpty) {
        throw FormatException('Missing $domain.$key in $language');
      }
      final names = RegExp(
        r'\{(\w+)(?=[,}])',
      ).allMatches(value).map((match) => match[1]).toSet().toList()..sort();
      current[key] = names.join(',');
    }
    if (language == 'en') signatures.addAll(current);
    if (jsonEncode(current) != jsonEncode(signatures)) {
      throw FormatException(
        'Match the keys and placeholders in both versions of $domain.arb',
      );
    }
    file.copySync('${inputs.path}/app_$language.arb');
  }
  final result = Process.runSync('flutter', [
    'gen-l10n',
    '--arb-dir=${inputs.path}',
    '--output-dir=$output',
    '--output-class=$type',
    '--output-localization-file=$filename',
    '--no-nullable-getter',
    '--format',
  ]);
  if (result.exitCode != 0) {
    stderr.write(result.stdout);
    stderr.write(result.stderr);
    exit(result.exitCode);
  }
}

void permissions() {
  const keys = ['NSCameraUsageDescription', 'NSLocalNetworkUsageDescription'];
  final directory = Directory('ios/Flutter/permissions')
    ..createSync(recursive: true);
  for (final language in ['zh', 'en']) {
    final file = File('../shared/strings/$language/mobileIOS.arb');
    final values = jsonDecode(file.readAsStringSync());
    if (values is! Map<String, dynamic> || values.length != keys.length) {
      throw FormatException(file.path);
    }
    final plist = StringBuffer();
    final config = StringBuffer();
    for (final key in keys) {
      final text = values[key];
      if (text is! String ||
          text.isEmpty ||
          text.contains(RegExp(r'[\r\n$/]'))) {
        throw FormatException(file.path);
      }
      plist.writeln('"$key" = ${jsonEncode(text)};');
      config.writeln('$key = $text');
    }
    final locale = language == 'zh' ? 'zh-Hans' : language;
    final folder = Directory('${directory.path}/$locale.lproj')..createSync();
    File('${folder.path}/InfoPlist.strings')
        .writeAsStringSync(plist.toString());
    if (language == 'en') {
      File('${directory.path}/Permissions.xcconfig')
          .writeAsStringSync(config.toString());
    }
  }
}

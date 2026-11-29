# Adds Planner's native files, the Shared day bridge and the widget extension to the Xcode project.
# Run on the build Mac before `pod install`:  ruby ios/scripts/add_widget_target.rb
# Safe to run again; it only adds what is missing.
require 'xcodeproj'

# The widget uses iOS 17 APIs (AppIntentTimelineProvider, AppEnum/AppEntity,
# Button(intent:), containerBackground, contentMarginsDisabled), so both widget
# deployment settings below must stay at 17.0. The app target stays at 14.0 and
# remains installable there; older devices simply get no widget extension.
WIDGET_DEPLOYMENT_TARGET = '17.0'

root = File.expand_path('../App', __dir__)
project = Xcodeproj::Project.open(File.join(root, 'App.xcodeproj'))
app = project.targets.find { |t| t.name == 'App' } or abort('App target not found')
app_group = project.main_group.find_subpath('App', false) or abort('App group not found')

# The app side of the App Group bridge (the widget reads what this plugin writes).
app_files = %w[PlannerNativePlugin.swift MainViewController.swift PlannerWidgetPlugin.swift]
app_files.each do |name|
  present = app.source_build_phase.files.any? { |f| f.file_ref && f.file_ref.path == name }
  app.add_file_references([app_group.new_file(name)]) unless present
end
app.build_configurations.each do |config|
  config.build_settings['CODE_SIGN_ENTITLEMENTS'] = 'App/App.entitlements'
end

widget = project.targets.find { |t| t.name == 'PlannerWidgets' }
if widget.nil?
  widget = project.new_target(:app_extension, 'PlannerWidgets', :ios, WIDGET_DEPLOYMENT_TARGET)
end

release = app.build_configurations.find { |c| c.name == 'Release' }
widget.build_configurations.each do |config|
  config.build_settings.merge!(
    'PRODUCT_BUNDLE_IDENTIFIER' => "#{release.build_settings['PRODUCT_BUNDLE_IDENTIFIER']}.widgets",
    'PRODUCT_NAME' => '$(TARGET_NAME)',
    'INFOPLIST_FILE' => 'PlannerWidgets/Info.plist',
    'GENERATE_INFOPLIST_FILE' => 'NO',
    'MARKETING_VERSION' => release.build_settings['MARKETING_VERSION'] || '1.0',
    'CURRENT_PROJECT_VERSION' => release.build_settings['CURRENT_PROJECT_VERSION'] || '1',
    'SWIFT_VERSION' => '5.0',
    'IPHONEOS_DEPLOYMENT_TARGET' => WIDGET_DEPLOYMENT_TARGET,
    'TARGETED_DEVICE_FAMILY' => '1,2',
    'SKIP_INSTALL' => 'YES',
    'APPLICATION_EXTENSION_API_ONLY' => 'YES',
    'CODE_SIGN_STYLE' => 'Automatic',
    'CODE_SIGN_ENTITLEMENTS' => 'PlannerWidgets/PlannerWidgets.entitlements',
    'LD_RUNPATH_SEARCH_PATHS' => ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
  )
end

# Xcode's Automatic Signing toggle is a project attribute, not just a build setting.
target_attributes = (project.root_object.attributes['TargetAttributes'] ||= {})
widget_attributes = (target_attributes[widget.uuid] ||= {})
widget_attributes['ProvisioningStyle'] = 'Automatic'

# Repair the link/embed wiring even when an older run already created the target:
# running this script twice must not add duplicate dependencies or embed entries.
unless app.dependencies.any? { |dependency| dependency.target == widget || dependency.name == widget.name }
  app.add_dependency(widget)
end

embed = app.copy_files_build_phases.find do |phase|
  phase.name == 'Embed Foundation Extensions' ||
    phase.files.any? { |build_file| build_file.file_ref == widget.product_reference }
end
embed ||= app.new_copy_files_build_phase('Embed Foundation Extensions')
embed.name = 'Embed Foundation Extensions'
embed.symbol_dst_subfolder_spec = :plug_ins
embedded = embed.files.find { |build_file| build_file.file_ref == widget.product_reference }
embedded ||= embed.add_file_reference(widget.product_reference)
attributes = (embedded.settings && embedded.settings['ATTRIBUTES']) || []
embedded.settings = { 'ATTRIBUTES' => (Array(attributes) + ['RemoveHeadersOnCopy']).uniq }

widget_root = File.join(root, 'PlannerWidgets')
group = project.main_group.children.find { |c| c.respond_to?(:path) && c.path == 'PlannerWidgets' } ||
        project.main_group.new_group('PlannerWidgets', 'PlannerWidgets')
sources = Dir.glob(File.join(widget_root, '**', '*.swift')).sort
abort('No widget sources found') if sources.empty?
added = 0
sources.each do |path|
  relative = path.delete_prefix("#{widget_root}/")
  reference = group.children.find { |c| c.respond_to?(:path) && c.path == relative } || group.new_file(relative)
  next if widget.source_build_phase.files.any? { |f| f.file_ref == reference }
  widget.add_file_references([reference])
  added += 1
end

project.save
puts "PlannerWidgets target ready (iOS #{WIDGET_DEPLOYMENT_TARGET}, #{added} new source file(s))"

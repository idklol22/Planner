package dev.planner.app

import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver

/**
 * Registered in AndroidManifest.xml as a second home-screen app widget
 * provider: the owner's own day ("My day"). The other provider
 * ([PlannerWidgetReceiver]) renders the shared day.
 */
class MyDayWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = MyDayWidget()
}
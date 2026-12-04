# expo-task-manager keeps a registered task's consumer by its class name and creates it again
# by reflection in a new process (TaskService: Class.forName, then
# getDeclaredConstructor(Context, TaskManagerUtilsInterface)): R8 neither renames nor removes it.
-keep class me.sattle.cardsocket.CardSocketTaskConsumer {
  <init>(android.content.Context, expo.modules.interfaces.taskManager.TaskManagerUtilsInterface);
}

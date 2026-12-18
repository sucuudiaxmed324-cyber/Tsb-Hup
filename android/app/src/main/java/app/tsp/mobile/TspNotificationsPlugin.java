package app.tsp.mobile;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "TspNotifications",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class TspNotificationsPlugin extends Plugin {

    public static final String CHANNEL_ID = "tsp_activity_channel";
    public static final String CHANNEL_NAME = "TSP Activity";

    public static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("TSP Exchange and Send Money activity notifications");
                manager.createNotificationChannel(channel);
            }
        }
    }

    public static boolean postNotification(Context context, String title, String body, int id) {
        try {
            ensureChannel(context);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                    return false;
                }
            }

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(context.getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true);

            NotificationManagerCompat.from(context).notify(id, builder.build());
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void initialize(PluginCall call) {
        ensureChannel(getContext());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("notifications") != PermissionState.GRANTED) {
                requestPermissionForAlias("notifications", call, "notificationsPermCallback");
                return;
            }
        }
        JSObject res = new JSObject();
        res.put("granted", true);
        res.put("channelId", CHANNEL_ID);
        call.resolve(res);
    }

    @PermissionCallback
    private void notificationsPermCallback(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        res.put("channelId", CHANNEL_ID);
        call.resolve(res);
    }

    @PluginMethod
    public void notify(PluginCall call) {
        String title = call.getString("title", "TSP");
        String body = call.getString("body", "");
        int id = call.getInt("id", (int) (System.currentTimeMillis() % 1000000));
        boolean shown = postNotification(getContext(), title, body, id);
        JSObject res = new JSObject();
        res.put("shown", shown);
        call.resolve(res);
    }

    @PluginMethod
    public void getDeviceInfo(PluginCall call) {
        String manufacturer = Build.MANUFACTURER != null ? Build.MANUFACTURER.trim() : "";
        String model = Build.MODEL != null ? Build.MODEL.trim() : "";
        String brand = Build.BRAND != null ? Build.BRAND.trim() : "";
        String release = Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE.trim() : "";

        JSObject res = new JSObject();
        res.put("manufacturer", manufacturer);
        res.put("model", model);
        res.put("brand", brand);
        res.put("osVersion", release.isEmpty() ? "Android" : "Android " + release);
        res.put("sdkInt", Build.VERSION.SDK_INT);
        res.put("platform", "android_apk");
        call.resolve(res);
    }
}

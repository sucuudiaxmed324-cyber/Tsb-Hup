package app.tsp.mobile;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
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
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
        @Permission(alias = "audio", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class TspNotificationsPlugin extends Plugin {

    public static final String LEGACY_CHANNEL_ID = "tsp_activity_channel";
    public static final String CHANNEL_ID = "tsp_activity_channel_v2";
    public static final String CHANNEL_NAME = "TSP Alerts";

    private static Uri getCustomSoundUri(Context context) {
        int resId = context.getResources().getIdentifier("tsp_notify", "raw", context.getPackageName());
        if (resId != 0) {
            return Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/" + resId);
        }
        return null;
    }

    public static boolean isRingerNormal(Context context) {
        try {
            AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            return am == null || am.getRingerMode() == AudioManager.RINGER_MODE_NORMAL;
        } catch (Exception ignored) {
            return true;
        }
    }

    public static void playChimeIfNormal(Context context) {
        if (!isRingerNormal(context)) {
            return;
        }
        Uri soundUri = getCustomSoundUri(context);
        if (soundUri == null) {
            return;
        }
        try {
            MediaPlayer player = new MediaPlayer();
            player.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            player.setDataSource(context, soundUri);
            player.setOnCompletionListener(MediaPlayer::release);
            player.setOnErrorListener((mp, what, extra) -> {
                mp.release();
                return true;
            });
            player.prepare();
            player.start();
        } catch (Exception ignored) {
            // Best-effort custom sound playback
        }
    }

    public static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                try {
                    if (manager.getNotificationChannel(LEGACY_CHANNEL_ID) != null) {
                        manager.deleteNotificationChannel(LEGACY_CHANNEL_ID);
                    }
                } catch (Exception ignored) {
                    // Ignore legacy channel cleanup errors
                }

                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("TSP Exchange, Send Money, Support, and System Alerts");
                channel.enableVibration(true);

                Uri soundUri = getCustomSoundUri(context);
                if (soundUri != null) {
                    AudioAttributes audioAttrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                    channel.setSound(soundUri, audioAttrs);
                }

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
                    playChimeIfNormal(context);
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

            Uri soundUri = getCustomSoundUri(context);
            if (soundUri != null) {
                builder.setSound(soundUri);
            }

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
    public void requestAudioPermission(PluginCall call) {
        if (getPermissionState("audio") == PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("audio", call, "audioPermCallback");
    }

    @PermissionCallback
    private void audioPermCallback(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", getPermissionState("audio") == PermissionState.GRANTED);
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

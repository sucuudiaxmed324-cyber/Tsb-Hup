package app.tsp.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UssdPlugin.class);
        registerPlugin(SmsReaderPlugin.class);
        registerPlugin(TspNotificationsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}

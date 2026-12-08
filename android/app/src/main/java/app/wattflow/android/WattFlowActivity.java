package app.wattflow.android;

import android.net.Uri;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

public final class WattFlowActivity extends LauncherActivity {
    @Override
    protected Uri getLaunchingUrl() {
        return Uri.parse(getString(R.string.wattflow_url));
    }
}

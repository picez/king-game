package com.cardmajlis.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;

// Stage 52.1: local replacement for @capacitor-community/in-app-review (its Gradle file breaks on AGP 9).
// JS: Capacitor.Plugins.InAppReview.requestReview(). Resolves once the flow ends; Play decides whether UI shows.
@CapacitorPlugin(name = "InAppReview")
public class InAppReviewPlugin extends Plugin {

    @PluginMethod
    public void requestReview(PluginCall call) {
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        ReviewManager manager = ReviewManagerFactory.create(getContext());
        manager.requestReviewFlow().addOnCompleteListener(request -> {
            if (!request.isSuccessful()) {
                call.resolve();
                return;
            }
            manager.launchReviewFlow(getActivity(), request.getResult()).addOnCompleteListener(done -> call.resolve());
        });
    }
}

package ir.mamanpapli.student;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** The background check (every ~15 minutes, also after a reboot). */
public class NotifJob extends JobService {
    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    Notifier.check(NotifJob.this);
                } finally {
                    jobFinished(params, false);
                }
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }
}

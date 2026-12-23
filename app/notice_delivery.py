"""Bounded, secret-free notification delivery history."""
import time
import requests


def deliver(provider, config, message, event, job_id, send, db, sleep=time.sleep):
    status, attempts = "failed", 0
    for attempt in range(2):
        attempts = attempt + 1
        try:
            send(provider, config, message)
            status = "delivered"
            break
        except requests.RequestException:
            if attempt == 0:
                sleep(1)
        except Exception:
            break
    with db() as c:
        c.execute("INSERT INTO notification_deliveries(ts,provider,event,job_id,status,attempts) VALUES(?,?,?,?,?,?)",
                  (time.time(), provider, event, job_id, status, attempts))
        c.execute("DELETE FROM notification_deliveries WHERE id NOT IN "
                  "(SELECT id FROM notification_deliveries ORDER BY id DESC LIMIT 1000)")
    return status == "delivered"

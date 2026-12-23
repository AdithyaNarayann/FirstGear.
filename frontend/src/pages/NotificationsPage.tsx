import { useEffect, useState } from "react";
import { Bell, CheckCheck, Play, RefreshCw, RotateCcw } from "lucide-react";
import { notificationsApi } from "../api/services";
import { ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { PageHeader } from "../components/ui/PageHeader";
import { KpiStrip } from "../components/ui/KpiStrip";
import { DataTable, type Column } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { btnPrimary, btnSecondary, ErrorAlert } from "../components/ui/FormControls";
import { formatDateTimeIST, humanizeEnum } from "../utils/format";
import type { NotificationItem } from "../types/api";

export function NotificationsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isStaff = user?.role === "admin" || user?.role === "receptionist";

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const load = async (p = page) => {
    setLoading(true);
    setError(null);
    try {
      const res = await notificationsApi.list({
        status: statusFilter || undefined,
        page: p,
        page_size: pageSize,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load notifications");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(page);
  }, [page, statusFilter]);

  const handleScan = async () => {
    setBusyAction("scan");
    try {
      const res = await notificationsApi.scanReminders();
      notify(
        `Scanned reminders: ${res.enqueued_lesson_reminders} lesson, ${res.enqueued_licence_alerts} licence, ${res.enqueued_vehicle_alerts} vehicle, ${res.enqueued_payment_reminders} payment queued.`,
        "success"
      );
      await load(1);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Scan failed", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleProcessDue = async () => {
    setBusyAction("process");
    try {
      const res = await notificationsApi.processDue();
      notify(
        `Outbox run: processed ${res.processed}, sent ${res.sent}, failed ${res.failed}.`,
        res.failed > 0 ? "info" : "success"
      );
      await load(page);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Process outbox failed", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetry = async (id: number) => {
    try {
      await notificationsApi.retry(id);
      notify("Notification marked for retry", "success");
      await load(page);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Retry failed", "error");
    }
  };

  const handleAcknowledge = async (id: number) => {
    try {
      await notificationsApi.acknowledge(id);
      notify("Notification acknowledged", "success");
      await load(page);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Acknowledge failed", "error");
    }
  };

  const cols: Column<NotificationItem>[] = [
    {
      key: "event",
      header: "Event & Subject",
      render: (n) => (
        <div className="max-w-md">
          <div className="font-medium text-[#171717]">
            {n.subject || humanizeEnum(n.event_type)}
          </div>
          <div className="text-[13px] text-[#57544F] mt-0.5">{n.body}</div>
          {n.last_error && (
            <div className="text-[12px] text-[#B5503A] mt-0.5">
              Error: {n.last_error}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "channel",
      header: "Channel / Recipient",
      render: (n) => (
        <div className="text-xs">
          <div className="font-medium text-[#171717] uppercase">{n.channel}</div>
          <div className="text-[#8A8884] font-mono">{n.recipient_address}</div>
          {n.provider_name && (
            <div className="text-[11px] text-[#8A8884]">{n.provider_name}</div>
          )}
        </div>
      ),
    },
    {
      key: "schedule",
      header: "Scheduled / Sent",
      render: (n) => (
        <div className="text-xs text-[#57544F]">
          <div>
            {n.status === "retry_scheduled" ? "Next Retry: " : "Due: "}
            {formatDateTimeIST(n.scheduled_for)}
          </div>
          {n.sent_at && (
            <div className="text-[#8A8884]">Sent: {formatDateTimeIST(n.sent_at)}</div>
          )}
          {n.last_error && (
            <div className="text-[11px] text-[#9E3F2B] mt-0.5 max-w-xs truncate" title={n.last_error}>
              {n.last_error}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (n) => (
        <div className="flex flex-col gap-1 items-start">
          <StatusBadge status={n.status} />
          <span className="text-[11px] text-[#8A8884]">
            Attempts: {n.attempts}/{n.max_attempts}
          </span>
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      className: "text-right",
      render: (n) => (
        <div className="flex items-center justify-end gap-2">
          {!n.acknowledged_at ? (
            <button
              type="button"
              onClick={() => void handleAcknowledge(n.id)}
              className="fg-press text-xs font-medium text-[#D94E34] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" /> Acknowledge
            </button>
          ) : (
            <span className="text-xs text-[#8A8884]">Read</span>
          )}
          {isStaff &&
            (n.status === "failed" || n.status === "retry_scheduled") && (
              <button
                type="button"
                onClick={() => void handleRetry(n.id)}
                className="fg-press text-xs font-medium text-[#B45309] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Retry Now
              </button>
            )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumbs={["Automation", "Notification Centre"]}
        title="Notifications & Reminders"
        subtitle="Durable transactional outbox. Without external WhatsApp/SMS credentials, deliveries dispatch via backend LoggingNotificationProvider."
        actions={
          isStaff && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleScan}
                className={btnSecondary}
              >
                <RefreshCw className="w-4 h-4" />{" "}
                {busyAction === "scan" ? "Scanning..." : "Scan Reminders"}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleProcessDue}
                className={btnPrimary}
              >
                <Play className="w-4 h-4" />{" "}
                {busyAction === "process" ? "Processing..." : "Process Due Outbox"}
              </button>
            </div>
          )
        }
      />

      <KpiStrip
        items={[
          { label: "Total Records", value: total, icon: <Bell className="w-4 h-4" /> },
          {
            label: "Pending / Retrying",
            value: items.filter((i) =>
              ["pending", "processing", "retry_scheduled"].includes(i.status)
            ).length,
          },
          {
            label: "Sent",
            value: items.filter((i) => i.status === "sent").length,
          },
          {
            label: "Failed",
            value: items.filter((i) => i.status === "failed").length,
          },
        ]}
      />

      <div className="my-4 flex items-center gap-2">
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="h-10 px-3.5 text-[13.5px] font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
        >
          <option value="">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="processing">Processing</option>
          <option value="retry_scheduled">Retry Scheduled</option>
          <option value="sent">Sent</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {error && (
        <div className="mb-4">
          <ErrorAlert message={error} />
        </div>
      )}

      <DataTable
        columns={cols}
        rows={items}
        keyField={(n) => n.id}
        loading={loading}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        emptyTitle="No notifications in queue"
        emptySubtitle="Booking confirmations, 24h lesson reminders, breakdown alerts, and payment receipts appear here."
      />
    </div>
  );
}

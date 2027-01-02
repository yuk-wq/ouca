// 集計の期間の変更。保存しても表は変わらず、次の集計の更新で使う。
import { useState } from 'preact/hooks';
import type { DashboardData } from '../../../shared/admin-api';
import { attempt, type Failure } from '../api/attempt';
import { createResend } from '../api/resend';
import type { AdminApi } from '../api/types';
import { PERIODS } from '../domain/analytics';
import { saveBand } from '../domain/messages';
import type { AggregationPeriod } from '../../../shared/types';
import { SaveFailureBand } from './form-parts';
import { Dialog } from './parts';

type Setting = DashboardData['periodSetting'];

const periodSaver = (api: AdminApi, setting: Setting) =>
  createResend({
    base: setting,
    send: (value: AggregationPeriod, { revision }: Setting) =>
      attempt(api.call('saveSettings', { changes: { aggregationPeriod: { value, revision } } })),
    read: () => attempt(api.call('getDashboard', {})),
    savedAs: ({ periodSetting }: DashboardData, sent) =>
      periodSetting.value === sent ? periodSetting : null,
    isUnchanged: ({ periodSetting }, { revision }) => periodSetting.revision === revision,
  });

export function PeriodDialog(props: {
  api: AdminApi;
  setting: Setting;
  onClose: () => void;
  onSaved: () => void;
  onReload: () => void;
}) {
  const { setting } = props;
  const [save] = useState(() => periodSaver(props.api, setting));
  const [value, setValue] = useState<AggregationPeriod>(setting.value || '全期間');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  async function submit(): Promise<void> {
    // 空の設定は、候補にない値のことがあるので、選び直さなくても送る
    if (value === setting.value && !sent) {
      props.onClose();
      return;
    }
    setBusy(true);
    setFailure(null);
    const result = await save(value);
    setBusy(false);
    setSent(true);
    if (result.ok) props.onSaved();
    else setFailure(result.failure);
  }
  return (
    <Dialog
      title="期間を変更"
      onClose={() => {
        if (!busy) props.onClose();
      }}
    >
      <SaveFailureBand
        band={failure && saveBand(failure, '保存', true)}
        onRetry={() => void submit()}
        onReload={props.onReload}
      />
      <fieldset class="admin__order" aria-label="集計の期間" disabled={busy}>
        {PERIODS.map((period) => (
          <label key={period} class="admin__check admin__check--line">
            <input
              type="radio"
              name="aggregation-period"
              checked={value === period}
              onChange={() => setValue(period)}
            />
            {period}
          </label>
        ))}
      </fieldset>
      <div class="admin__actions">
        <button type="button" class="admin__button" disabled={busy} onClick={props.onClose}>
          キャンセル
        </button>
        <button
          type="button"
          class="admin__button admin__button--primary"
          disabled={busy || failure?.code === 'CONFLICT'}
          onClick={() => void submit()}
        >
          {busy ? '保存中' : '保存'}
        </button>
      </div>
    </Dialog>
  );
}

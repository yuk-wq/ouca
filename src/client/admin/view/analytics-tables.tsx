// 集計の表とグラフ（豆、週、お客さん）。
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { DashboardData } from '../../../shared/admin-api';
import type { MergePerson } from '../../../shared/dashboard/merge';
import { averageTexts, barPercent, chartWeeks, visitText } from '../domain/analytics';
import { jstToday, monthDay, shortDate, yen } from '../domain/format';

const grams = (amount: number): string => `${amount.toLocaleString('ja-JP')}g`;
/** グラフの日付を出す間隔。 */
const LABEL_EVERY = 4;

const AmountRow = (props: {
  name: string;
  grams: number;
  percent: number;
  note: string;
  children?: ComponentChildren;
}) => (
  <div class="admin__row">
    <p class="admin__split admin__amount">
      <span>{props.name}</span>
      <strong>{grams(props.grams)}</strong>
    </p>
    <div class="admin__bar" aria-hidden="true">
      <span style={{ width: `${props.percent}%` }} />
    </div>
    <p class="admin__meta">{props.note}</p>
    {props.children}
  </div>
);

export function ProductTable({ rows }: { rows: DashboardData['byProduct'] }) {
  const all = rows.map((r) => r.grams);
  return (
    <>
      {rows.map((r, i) => (
        <AmountRow
          key={i}
          name={r.productName}
          grams={r.grams}
          percent={barPercent(r.grams, all)}
          note={`${r.buyers}人 / 2回以上 ${r.repeatBuyers}人 / お気に入り ${r.hearts}`}
        />
      ))}
    </>
  );
}

export function WeekTable({ rows, now }: { rows: DashboardData['byWeek']; now: Date }) {
  const today = jstToday(now);
  const isThisWeek = (start: string) =>
    start <= today && Date.parse(today) - Date.parse(start) < 7 * 24 * 60 * 60 * 1000;
  const weeks = chartWeeks(rows);
  const totals = weeks.map((w) => w.total);
  const highest = totals.indexOf(Math.max(...totals));
  const title = `週別の金額（直近${weeks.length}週）`;
  return (
    <>
      <div class="admin__row">
        <p class="admin__chart-title">{title}</p>
        <div class="admin__chart" role="img" aria-label={title}>
          {weeks.map((w, i) => (
            <div key={w.weekStartedOn} class="admin__chart-column">
              <span class="admin__chart-value">{i === highest ? yen(w.total) : ''}</span>
              <span class="admin__chart-frame">
                <span style={{ height: `${barPercent(w.total, totals)}%` }} />
              </span>
              <span class="admin__chart-date">
                {isThisWeek(w.weekStartedOn)
                  ? '今週'
                  : i % LABEL_EVERY === 0
                    ? monthDay(w.weekStartedOn)
                    : ''}
              </span>
            </div>
          ))}
        </div>
      </div>
      {[...rows].reverse().map((w) => (
        <div key={w.weekStartedOn} class="admin__row">
          <p>
            {shortDate(w.weekStartedOn, now)}〜{isThisWeek(w.weekStartedOn) ? '　今週' : ''}
          </p>
          <p class="admin__meta">
            {w.orderCount}件　{grams(w.grams)}　{yen(w.total)}
          </p>
        </div>
      ))}
    </>
  );
}

export function PersonTable(props: {
  dashboard: DashboardData;
  persons: MergePerson[];
  now: Date;
  disabled: boolean;
  onEdit: (person: MergePerson) => void;
}) {
  const { dashboard } = props;
  const [opened, setOpened] = useState<readonly string[]>([]);
  const all = dashboard.byPerson.map((r) => r.grams);
  return (
    <>
      {dashboard.byPerson.map((r) => {
        const isOpen = opened.includes(r.name);
        // 統合した後に集計を更新していないと、表の名前の人がいないことがある
        const person = props.persons.find((p) => p.name === r.name);
        const details: [string, string][] = [
          ['よく買う豆', r.topProducts.join('、')],
          ['お気に入り', r.favorites.join('、')],
          ['味の平均', averageTexts(dashboard, r.scaleAverages).join('\n')],
          ['含まれる名前', person?.rows.map((row) => row.orderName).join('、') ?? ''],
        ];
        return (
          <AmountRow
            key={r.name}
            name={r.name}
            grams={r.grams}
            percent={barPercent(r.grams, all)}
            note={visitText(r.orderCount, r.lastOrderedOn, props.now)}
          >
            <button
              type="button"
              class="admin__disclosure"
              aria-expanded={isOpen}
              aria-label={`${r.name}の内訳を${isOpen ? '閉じる' : '見る'}`}
              onClick={() =>
                setOpened(isOpen ? opened.filter((n) => n !== r.name) : [...opened, r.name])
              }
            >
              内訳を{isOpen ? '閉じる' : '見る'}
            </button>
            {isOpen ? (
              <div class="admin__details">
                {details
                  .filter(([, value]) => value !== '')
                  .map(([label, value]) => (
                    <div key={label} class="admin__detail">
                      <p class="admin__meta">{label}</p>
                      <p class="admin__text">{value}</p>
                    </div>
                  ))}
                {person ? (
                  <button
                    type="button"
                    class="admin__link"
                    disabled={props.disabled}
                    onClick={() => props.onEdit(person)}
                  >
                    名前の編集
                  </button>
                ) : null}
              </div>
            ) : null}
          </AmountRow>
        );
      })}
    </>
  );
}

// 所有アカウント認証（docs/to-be/spec/loader.md §7 の共通の決まり）。比べるのは文字列の完全な一致。

/** active が空でなく effective と同じとき、そのメールアドレス。違えば null。 */
export function sessionEmail(): string | null {
  try {
    const active = Session.getActiveUser().getEmail();
    const effective = Session.getEffectiveUser().getEmail();
    return typeof active === 'string' && active !== '' && active === effective ? active : null;
  } catch {
    return null;
  }
}

/** スプレッドシートが null でなく、getOwner() が null でなく、そのメールアドレスが email と同じ。 */
export function isOwnerOf(
  spreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet | null,
  email: string,
): boolean {
  try {
    if (spreadsheet === null) return false;
    const owner = spreadsheet.getOwner();
    return owner !== null && owner.getEmail() === email;
  } catch {
    return false;
  }
}

/** 所有アカウント認証の全体。 */
export function isOwnerAccount(
  spreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet | null,
): boolean {
  const email = sessionEmail();
  return email !== null && isOwnerOf(spreadsheet, email);
}

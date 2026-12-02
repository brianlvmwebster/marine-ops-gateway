export const centralLogoutUrl = 'https://www.marineopstech.net/login?signedOut=1';

export async function completeLogout({queryClient, postLogout, production, redirect}) {
  // Stop an older session response from restoring authentication during logout.
  await queryClient.cancelQueries();
  const result = await postLogout();
  if ('error' in result) throw new Error(result.message || result.error);
  if (production) {
    // Keep protected routes mounted until navigation; central logout clears its
    // separate host-only cookie before login is allowed to redirect again.
    redirect(centralLogoutUrl);
    return;
  }
  queryClient.clear();
  queryClient.setQueryData(['auth', 'session'], null);
}

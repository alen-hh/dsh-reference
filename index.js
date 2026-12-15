/**
 * Host half of the reference bundle.
 *
 * Both reference sources are Client behaviours: the selection quote (from the
 * conversation, a Sidebar file preview or terminal) inserts
 * through the conversation input facade, and the page-element picker runs
 * inside the mounted Browser tab. This row exists so the Loader publishes the
 * package's `dsh.client` bundle; it registers nothing.
 */
export function apply() {}

// Small "are you sure?" dialog. `messageHtml` is inserted as HTML.
export function confirmDialog(messageHtml, onConfirm) {
  const backdrop = document.createElement('div')
  backdrop.className = 'modal-backdrop open'
  backdrop.innerHTML = `
    <div class="modal">
      <p style="font-size:14px;color:var(--text-1);line-height:1.5;margin-bottom:1.25rem">${messageHtml}</p>
      <div class="modal-actions">
        <button class="btn-cancel" id="ic-cancel">Cancel</button>
        <button class="btn-danger-sm" id="ic-confirm" style="padding:7px 16px">Confirm</button>
      </div>
    </div>
  `
  document.body.appendChild(backdrop)

  const close = () => backdrop.remove()
  backdrop.querySelector('#ic-cancel').onclick = close
  backdrop.querySelector('#ic-confirm').onclick = () => {
    close()
    onConfirm()
  }
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close()
  })
}

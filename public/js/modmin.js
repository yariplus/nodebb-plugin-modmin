// Modmin category page.
define('forum/modmin/category', [
  'alerts',
  'bootbox',
  'autocomplete',
  'iconSelect',
  'translator',
], function (alerts, bootbox, autocomplete, iconSelect, translator) {
  const Modmin = {}

  // The category that was picked with the keyboard, so the select should have
  // the focus again on its page.
  let refocusCid = null

  // The page being shown. The functions below get it as `page`, so a dialog or
  // a slow answer from an earlier page can't act on the category shown now.
  Modmin.init = function () {
    const data = ajaxify.data
    const page = { el: $('#modmin'), cid: parseInt(data.cid, 10) || 0, data: data, left: false, button: null }

    // NodeBB can call this twice for one page, if a link was clicked again while
    // this script was still loading.
    if (page.el.data('ready')) return

    // It can also call this for the page before, with the data of the next one.
    if ((parseInt(page.el.attr('data-cid'), 10) || 0) !== page.cid) return

    page.el.data('ready', true)

    // The page stays on the screen, and can be clicked, while the next one loads.
    $(window).one('action:ajaxify.start', function () {
      page.left = true
      $(window).off('hashchange', openFromHash)
    })

    initSelect(page)

    page.el.on('change', 'input[data-privilege]', function () {
      onPrivilegeChange(page, $(this))
    })

    page.el.on('click', '[data-action]', function () {
      const button = $(this)
      const action = actions[button.attr('data-action')]

      if (page.left) return alerts.error('[[modmin:error_page_left]]')

      // The button can still have the focus while its dialog opens.
      if (isDialogOpen()) return

      // Off until the dialog is open or the change is made, so a double click
      // doesn't do it twice.
      button.prop('disabled', true)
      page.button = button

      Promise.resolve(action(page)).catch(alerts.error).finally(function () {
        button.prop('disabled', false)
        focusButton(page)
      })
    })

    // Links to /modmin#addCategory open the dialog, also from this page. The
    // hash is removed so the same link works again.
    function openFromHash () {
      if (window.location.hash !== '#addCategory' || page.cid !== 0) return

      // NodeBB needs the page's address in the state for the back button.
      const { pathname, search } = window.location
      window.history.replaceState({ url: ajaxify.currentPage + search }, '', pathname + search)
      page.el.find('[data-action="addCategory"]').trigger('click')
    }

    // The template turns the page off until everything above works.
    page.el.prop('inert', false)

    $(window).on('hashchange', openFromHash)
    openFromHash()
  }

  // Opens the category picked in the select.
  function initSelect (page) {
    const select = $('#modmin-category')
    let byKeyboard = false
    let timer = null

    // Whether the value was changed, but its page isn't loading yet.
    let waiting = false

    function cancel () {
      clearTimeout(timer)
      waiting = false
    }

    // The page may already be loading another category that was picked first.
    function open () {
      cancel()
      if (!$.contains(document, select[0])) return

      const cid = parseInt(select.val(), 10) || 0
      refocusCid = byKeyboard && select.is(':focus') ? cid : null
      ajaxify.go('modmin/category/' + (cid || ''))
    }

    // Arrow keys and typing a name change the value on every key press, so wait
    // until the user has stopped before leaving the page.
    function openSoon () {
      cancel()
      waiting = true
      timer = setTimeout(open, 700)

      // Unless they go somewhere else first.
      $(window).off('action:ajaxify.start', cancel).one('action:ajaxify.start', cancel)
    }

    select.on('pointerdown', function () {
      byKeyboard = false
      clearTimeout(timer)
    })
    select.on('keydown', function () {
      byKeyboard = true
      if (waiting) openSoon()
    })
    select.on('change', () => byKeyboard ? openSoon() : open())
    select.on('blur', () => waiting && open())

    // A moment later, because NodeBB takes the focus away after loading a page.
    if (refocusCid === page.cid) setTimeout(() => select.trigger('focus'), 0)
    refocusCid = null
  }

  // Whether the user is still on the page, and hasn't gone somewhere else.
  function isOpen (page) {
    return !page.left && $.contains(document, page.el[0])
  }

  function go (page, url) {
    if (isOpen(page)) ajaxify.go(url)
  }

  function refresh (page) {
    if (isOpen(page)) ajaxify.refresh()
  }

  // Bootstrap marks the page as soon as a dialog starts to open, and the dialog
  // a moment later.
  function isDialogOpen () {
    return $('.modal.show, .modal-open').length > 0
  }

  // Nothing has the focus after a dialog closes, so someone using the keyboard
  // would start at the top of the page again. Go back to the button they used.
  function focusButton (page) {
    if (!isOpen(page) || !page.button || isDialogOpen()) return
    if (document.activeElement === document.body) page.button[0].focus({ preventScroll: true })
  }

  function emit (method, data) {
    return new Promise(function (resolve, reject) {
      // Without a connection the message would be sent once it's back, even if
      // the user has given up on it by then.
      if (!socket.connected) return reject(new Error('[[modmin:error_offline]]'))

      // The answer never comes if the connection is lost before it.
      const onDisconnect = () => reject(new Error('[[modmin:error_disconnected]]'))
      socket.once('disconnect', onDisconnect)

      socket.emit('plugins.modmin.categories.' + method, data, function (err, result) {
        socket.off('disconnect', onDisconnect)
        if (err) return reject(err)
        resolve(result)
      })
    })
  }

  // Dialogs don't get translated automatically, so translate the text first.
  function translate (...keys) {
    return Promise.all(keys.map(key => translator.translate('[[' + key + ']]')))
  }

  // Closes a dialog when the user leaves the page it's about, e.g. with the
  // back button. Otherwise it would stay open on top of the next page.
  function closeOnLeave (page, modal) {
    let left = !isOpen(page)

    const close = function () {
      left = true
      modal.modal('hide')
    }

    $(window).on('action:ajaxify.start', close)

    modal.on('hidden.bs.modal', function () {
      $(window).off('action:ajaxify.start', close)
      setTimeout(focusButton, 0, page)
    })
    // Bootstrap ignores the first try if the dialog is still opening.
    modal.on('shown.bs.modal', function () {
      if (left) close()
    })
  }

  // Shows a dialog and waits for the answer. `show` gets the callback and
  // returns the dialog. The answer is null if it's closed without one.
  function ask (page, show) {
    return new Promise(function (resolve) {
      const modal = show(resolve)

      closeOnLeave(page, modal)
      modal.on('hidden.bs.modal', () => resolve(null))
    })
  }

  async function confirm (page, key) {
    const [message] = await translate(key)

    return await ask(page, callback => bootbox.confirm(message, callback))
  }

  function onPrivilegeChange (page, checkbox) {
    const row = checkbox.parents('tr')
    const state = checkbox.prop('checked')

    // One change at a time. The box isn't disabled meanwhile, since that would
    // take the focus away from someone using the keyboard.
    if (checkbox.data('saving') || page.left) {
      checkbox.prop('checked', !state)
      if (page.left) alerts.error('[[modmin:error_page_left]]')
      return
    }

    checkbox.data('saving', true).addClass('opacity-50')

    emit('setPrivilege', {
      cid: page.cid,
      member: row.attr('data-member'),
      privilege: checkbox.attr('data-privilege'),
      set: state,
    }).catch(function (err) {
      checkbox.prop('checked', !state)
      alerts.error(err)
    }).finally(function () {
      checkbox.data('saving', false).removeClass('opacity-50')
    })
  }

  async function searchDialog (page, titleKey, placeholderKey, search, onSelect) {
    const [title, placeholder] = await translate(titleKey, placeholderKey)
    const input = $('<input class="form-control" autocomplete="off">').attr('placeholder', placeholder)

    const modal = bootbox.dialog({
      title: title,
      message: input,
      onEscape: true,
    })

    closeOnLeave(page, modal)

    modal.on('shown.bs.modal', function () {
      input.trigger('focus')

      search(input, function (ev, ui) {
        onSelect(ui.item)
        modal.modal('hide')
      })
    })
  }

  // Adds an empty row for a user or group with no privileges here yet.
  // Nothing is saved until a box gets ticked.
  async function addRow (page, type, id, name) {
    const table = page.el.find('.modmin-privileges[data-type="' + type + '"]')
    const existing = table.find('tbody tr').filter(function () {
      return String($(this).attr('data-member')) === String(id)
    })

    if (existing.length) {
      existing[0].scrollIntoView({ block: 'center' })
      return
    }

    const locked = type === 'groups' && page.data.lockedGroups.includes(name)
    const columns = (page.data.privileges[type] || {}).columns || []
    const row = $('<tr>').attr('data-member', id)
    const cell = $('<td class="modmin-member">').append($('<span>').text(name))

    if (locked) cell.append(' ', $('<span class="text-muted">').text((await translate('modmin:admins_only'))[0]))

    row.append(cell)
    columns.forEach(function (column) {
      row.append($('<td class="text-center">').append(
        $('<input type="checkbox" class="form-check-input" autocomplete="off">')
          .attr({ 'data-privilege': column.privilege, 'aria-label': name + ': ' + column.label })
          .prop('disabled', locked)
      ))
    })

    table.find('tbody').append(row)
    row[0].scrollIntoView({ block: 'center' })
  }

  const actions = {}

  actions.addUser = function (page) {
    return searchDialog(page, 'modmin:find_user', 'modmin:find_user_placeholder', autocomplete.user, function (item) {
      addRow(page, 'users', item.user.uid, item.user.username)
    })
  }

  actions.addGroupRow = async function (page) {
    if (!((page.data.privileges.groups || {}).columns || []).length) {
      throw new Error('[[modmin:error_no_group_privileges]]')
    }

    await searchDialog(page, 'modmin:find_group', 'modmin:find_group_placeholder', autocomplete.group, function (item) {
      addRow(page, 'groups', item.group.name, item.group.name)
    })
  }

  actions.copyToChildren = async function (page) {
    if (!await confirm(page, 'modmin:confirm_copy_to_children')) return

    await emit('copyPrivilegesToChildren', { cid: page.cid })
    alerts.success('[[modmin:privileges_copied]]')
  }

  actions.copyPrivilegesFrom = async function (page) {
    // The same list as the select on the page, which shows what is a subcategory
    // of what, and which ones are disabled.
    const options = $('#modmin-category option').get()
      .filter(option => option.value !== '0' && option.value !== String(page.cid))
      .map(option => ({ text: option.text, value: option.value }))

    if (!options.length) throw new Error('[[modmin:error_no_other_categories]]')

    const [title] = await translate('modmin:copy_from_title')
    const fromCid = await ask(page, callback => bootbox.prompt({
      title: title,
      inputType: 'select',
      inputOptions: options,
      callback: callback,
    }))

    if (!fromCid) return

    await emit('copyPrivilegesFrom', { toCid: page.cid, fromCid: parseInt(fromCid, 10) })
    alerts.success('[[modmin:privileges_copied]]')
    refresh(page)
  }

  // <input type="color"> only takes #rrggbb.
  function toColorInput (color) {
    color = String(color || '')
    if (/^#[0-9a-f]{3}$/i.test(color)) return '#' + color.slice(1).split('').map(c => c + c).join('')
    if (/^#[0-9a-f]{6}$/i.test(color)) return color
    if (/^#[0-9a-f]{8}$/i.test(color)) return color.slice(0, 7)
    return ''
  }

  // Shows the category form. onSubmit gets the form values and returns a promise.
  // If it rejects, the dialog stays open. When editing, only the values that were
  // changed are sent, so that saving doesn't undo what someone else changed.
  async function categoryDialog (page, titleKey, data, onSubmit) {
    const [title, cancel, save] = await translate(titleKey, 'modules:bootbox.cancel', 'modules:bootbox.confirm')

    const formData = Object.assign({}, data, {
      color: toColorInput(data.color) || '#000000',
      bgColor: toColorInput(data.bgColor) || '#000000',
    })

    const html = await app.parseAndTranslate('modmin/edit_category', formData)

    // Filled in here because older NodeBB 4 versions translate the whole template,
    // which would replace a translation key an admin used as the name.
    html.find('#category-name').val(data.name)
    html.find('#category-description').val(data.description)

    const readForm = () => ({
      name: html.find('#category-name').val().trim(),
      description: html.find('#category-description').val().trim(),
      icon: html.find('#category-icon i').attr('value') || '',
    })

    const before = readForm()

    // If the picker couldn't show the old colour, only save it when a new one is picked.
    const picked = { color: !!data.isNew, bgColor: !!data.isNew }

    const modal = bootbox.dialog({
      title: title,
      message: html,
      onEscape: true,
      buttons: {
        cancel: {
          label: cancel,
          className: 'btn-link',
        },
        save: {
          label: save,
          className: 'btn-primary',
          callback: function () {
            submit()
            return false
          },
        },
      },
    })

    closeOnLeave(page, modal)

    function submit () {
      const button = modal.find('.modal-footer .btn-primary')
      if (button.prop('disabled')) return

      const values = readForm()

      if (!data.isNew) {
        Object.keys(values).filter(key => values[key] === before[key]).forEach(key => delete values[key])
      }

      if (picked.color) values.color = html.find('#category-color').val()
      if (picked.bgColor) values.bgColor = html.find('#category-bgColor').val()

      button.prop('disabled', true)

      onSubmit({
        group: html.find('#category-group').prop('checked'),
        userTitleEnabled: html.find('#category-badge').prop('checked'),
        owner: (html.find('#category-owner').val() || '').trim(),
        data: values,
      }).then(function () {
        modal.modal('hide')
      }).catch(function (err) {
        button.prop('disabled', false)
        // Turning it off took the focus away, and Esc needs it in the dialog.
        if (document.activeElement === document.body) button.trigger('focus')
        alerts.error(err)
      })
    }

    // Pressing Enter in the name submits the form, which would reload the page.
    modal.find('#modmin-category-form').on('submit', function (ev) {
      ev.preventDefault()
      submit()
    })

    // Whether Esc was pressed in the field itself. In the browser's colour popup
    // only letting go of the key gets here, and would close the dialog as well.
    let pressedEsc = false

    modal.find('#category-color, #category-bgColor').on('input change', function () {
      picked[this.id === 'category-color' ? 'color' : 'bgColor'] = true
    }).on('keydown', function (ev) {
      pressedEsc = ev.key === 'Escape'
    }).on('keyup', function (ev) {
      if (ev.key === 'Escape' && !pressedEsc) ev.stopPropagation()
      pressedEsc = false
    })

    // Whether Esc and Enter are meant for the list of users under the owner.
    let inList = false

    modal.find('#category-name, #category-owner').on('keydown', function (ev) {
      inList = $('.ui-autocomplete:visible').length > 0

      // Esc closes only the list. Without this it closes the dialog as well.
      if (inList && ev.key === 'Escape') ev.stopPropagation()

      // Enter does nothing by itself if the form has a second text field.
      if (inList || ev.key !== 'Enter' || ev.originalEvent.isComposing) return
      ev.preventDefault()
      submit()
    }).on('keyup', function (ev) {
      if (inList && ev.key === 'Escape') ev.stopPropagation()
    })

    let picking = false
    let closed = false

    modal.find('#category-icon').on('click', function () {
      if (picking) return
      picking = true

      const button = $(this)

      iconSelect.init(button.find('i'))

      // It can't be closed yet while it's opening, so that waits until now.
      $(document).on('shown.bs.modal', function onShown (ev) {
        if (!$(ev.target).find('.nbb-fa-icons').length) return
        $(document).off('shown.bs.modal', onShown)
        if (closed) closeIconPicker(page)
      })

      // The next dialog to close is the icon picker, or this one if the user
      // has already left. Go back to where the keyboard was.
      $(document).one('hidden.bs.modal', function () {
        picking = false
        keepFocusIn(modal)
        button.trigger('focus')
      })
    })

    modal.on('hidden.bs.modal', function () {
      closed = true
      closeIconPicker(page)
    })

    modal.on('shown.bs.modal', function () {
      modal.find('#category-name').trigger('focus')

      if (modal.find('#category-owner').length) autocomplete.user(modal.find('#category-owner'))
    })
  }

  // Bootstrap lets the Tab key out of a dialog once another one on top of it has
  // been closed. It has no public way to turn that off again.
  function keepFocusIn (modal) {
    const instance = $.fn.modal.Constructor.getInstance(modal[0])
    const trap = instance && instance._focustrap
    if (!trap) return

    trap.deactivate()
    trap.activate()
  }

  function closeIconPicker (page) {
    const picker = $('.nbb-fa-icons').closest('.modal')

    picker.on('hidden.bs.modal', () => setTimeout(focusButton, 0, page))
    picker.modal('hide')
  }

  function newCategoryData (page) {
    return {
      isNew: true,
      isSubcategory: page.cid > 0,
      closesWithGroup: page.data.closesWithGroup,
      isGroupAssigner: page.data.isGroupAssigner,
      showOwner: page.data.showOwner,
      name: '',
      description: '',
      color: '#ffffff',
      bgColor: '#4c6ef5',
      icon: 'fa-comments',
    }
  }

  actions.addCategory = function (page) {
    return categoryDialog(page, 'modmin:add_category', newCategoryData(page), async function (values) {
      const result = await emit('addCategory', Object.assign({ cid: 0 }, values))

      alerts.success(result.disabled ? '[[modmin:category_added_awaiting]]' : '[[modmin:category_added]]')
      go(page, 'modmin/category/' + result.cid)
    })
  }

  actions.addSubcategory = function (page) {
    return categoryDialog(page, 'modmin:new_subcategory', newCategoryData(page), async function (values) {
      const result = await emit('addSubcategory', Object.assign({ cid: page.cid }, values))

      alerts.success('[[modmin:subcategory_added]]')
      go(page, 'modmin/category/' + result.cid)
    })
  }

  actions.editCategory = function (page) {
    const category = page.data.category

    return categoryDialog(page, 'modmin:edit_category', {
      name: category.name,
      description: category.description,
      color: category.color,
      bgColor: category.bgColor,
      // NodeBB says 'hidden' when a category has no icon.
      icon: category.icon === 'hidden' ? '' : category.icon,
    }, async function (values) {
      await emit('editCategory', { cid: page.cid, data: values.data })

      alerts.success('[[modmin:category_edited]]')
      refresh(page)
    })
  }

  actions.addGroup = async function (page) {
    await emit('addGroup', { cid: page.cid })
    alerts.success('[[modmin:group_owned]]')
    refresh(page)
  }

  actions.deleteCategory = async function (page) {
    const purge = page.data.deletePurges

    if (!await confirm(page, purge ? 'modmin:confirm_deletion' : 'modmin:confirm_disable')) return

    const result = await emit('deleteCategory', { cid: page.cid, purge: purge })

    alerts.success(result.purged ? '[[modmin:category_deleted]]' : '[[modmin:category_disabled]]')

    // Without any category left to manage, there is no modmin page to show.
    go(page, result.managesMore ? 'modmin' : '')
  }

  return Modmin
})

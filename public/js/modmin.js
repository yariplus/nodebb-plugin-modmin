// Modmin category page.
define('forum/modmin/category', [
  'alerts',
  'bootbox',
  'autocomplete',
  'iconSelect',
  'translator',
], function (alerts, bootbox, autocomplete, iconSelect, translator) {
  const Modmin = {}

  // The page being shown. The functions below get it as `page`, so a dialog or
  // a slow answer from an earlier page can't act on the category shown now.
  Modmin.init = function () {
    const data = ajaxify.data
    const page = { el: $('#modmin'), cid: parseInt(data.cid, 10) || 0, data: data }

    $('#modmin-category').on('change', function () {
      const selected = parseInt($(this).val(), 10)
      ajaxify.go('modmin/category/' + (selected || ''))
    })

    page.el.on('change', 'input[data-privilege]', function () {
      onPrivilegeChange(page, $(this))
    })

    page.el.on('click', '[data-action]', function () {
      const button = $(this)
      const action = actions[button.attr('data-action')]

      // Off until the dialog is open or the change is made, so a double click
      // doesn't do it twice.
      button.prop('disabled', true)
      Promise.resolve(action(page)).catch(alerts.error).finally(() => button.prop('disabled', false))
    })

    if (window.location.hash === '#addCategory' && page.cid === 0) {
      actions.addCategory(page).catch(alerts.error)
    }
  }

  // Whether the user is still on the page, and hasn't gone somewhere else.
  function isOpen (page) {
    return $.contains(document, page.el[0])
  }

  function go (page, url) {
    if (isOpen(page)) ajaxify.go(url)
  }

  function refresh (page) {
    if (isOpen(page)) ajaxify.refresh()
  }

  function emit (method, data) {
    return new Promise(function (resolve, reject) {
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

    modal.on('hidden.bs.modal', () => $(window).off('action:ajaxify.start', close))
    // Bootstrap ignores the first try if the dialog is still opening.
    modal.on('shown.bs.modal', () => left && close())
  }

  async function confirm (page, key) {
    const [message] = await translate(key)

    return await new Promise(resolve => closeOnLeave(page, bootbox.confirm(message, resolve)))
  }

  function onPrivilegeChange (page, checkbox) {
    const row = checkbox.parents('tr')
    const state = checkbox.prop('checked')

    checkbox.prop('disabled', true)

    emit('setPrivilege', {
      cid: page.cid,
      member: row.attr('data-member'),
      privilege: checkbox.attr('data-privilege'),
      set: state,
    }).catch(function (err) {
      checkbox.prop('checked', !state)
      alerts.error(err)
    }).finally(function () {
      checkbox.prop('disabled', false)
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
  function addRow (page, type, id, label) {
    const table = page.el.find('.modmin-privileges[data-type="' + type + '"]')
    const existing = table.find('tbody tr').filter(function () {
      return String($(this).attr('data-member')) === String(id)
    })

    if (existing.length) {
      existing[0].scrollIntoView({ block: 'center' })
      return
    }

    const columns = (page.data.privileges[type] || {}).columns || []
    const row = $('<tr>').attr('data-member', id)

    row.append($('<td class="modmin-member">').append(label))
    columns.forEach(function (column) {
      row.append($('<td class="text-center">').append(
        $('<input type="checkbox" class="form-check-input" autocomplete="off">').attr('data-privilege', column.privilege)
      ))
    })

    table.find('tbody').append(row)
    row[0].scrollIntoView({ block: 'center' })
  }

  const actions = {}

  actions.addUser = function (page) {
    return searchDialog(page, 'modmin:find_user', 'modmin:find_user_placeholder', autocomplete.user, function (item) {
      addRow(page, 'users', item.user.uid, $('<span>').text(item.user.username))
    })
  }

  actions.addGroupRow = async function (page) {
    if (!((page.data.privileges.groups || {}).columns || []).length) {
      throw new Error('[[modmin:error_no_group_privileges]]')
    }

    await searchDialog(page, 'modmin:find_group', 'modmin:find_group_placeholder', autocomplete.group, function (item) {
      addRow(page, 'groups', item.group.name, $('<span>').text(item.group.name))
    })
  }

  actions.copyToChildren = async function (page) {
    if (!await confirm(page, 'modmin:confirm_copy_to_children')) return

    await emit('copyPrivilegesToChildren', { cid: page.cid })
    alerts.success('[[modmin:privileges_copied]]')
  }

  actions.copyPrivilegesFrom = async function (page) {
    const options = page.data.categories
      .filter(category => category.cid !== page.cid)
      .map(category => ({ text: category.name, value: String(category.cid) }))

    if (!options.length) throw new Error('[[modmin:error_no_other_categories]]')

    const [title] = await translate('modmin:copy_from_title')
    const fromCid = await new Promise(resolve => closeOnLeave(page, bootbox.prompt({
      title: title,
      inputType: 'select',
      inputOptions: options,
      callback: resolve,
    })))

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
        alerts.error(err)
      })
    }

    // Pressing Enter in the name submits the form, which would reload the page.
    modal.find('#modmin-category-form').on('submit', function (ev) {
      ev.preventDefault()
      submit()
    })

    modal.find('#category-color, #category-bgColor').on('input change', function () {
      picked[this.id === 'category-color' ? 'color' : 'bgColor'] = true
    })

    modal.find('#category-icon').on('click', function () {
      iconSelect.init($(this).find('i'))
    })

    modal.on('shown.bs.modal', function () {
      modal.find('#category-name').trigger('focus')

      if (modal.find('#category-owner').length) autocomplete.user(modal.find('#category-owner'))
    })
  }

  function newCategoryData (page) {
    return {
      isNew: true,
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

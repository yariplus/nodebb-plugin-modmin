// Modmin category page.
define('forum/modmin/category', [
  'alerts',
  'bootbox',
  'autocomplete',
  'iconSelect',
  'translator',
], function (alerts, bootbox, autocomplete, iconSelect, translator) {
  const Modmin = {}

  let cid

  Modmin.init = function () {
    const page = $('#modmin')

    cid = parseInt(ajaxify.data.cid, 10) || 0

    $('#modmin-category').on('change', function () {
      const selected = parseInt($(this).val(), 10)
      ajaxify.go('modmin/category/' + (selected || ''))
    })

    page.on('change', 'input[data-privilege]', onPrivilegeChange)

    page.on('click', '[data-action="addUser"]', Modmin.addUser)
    page.on('click', '[data-action="addGroupRow"]', Modmin.addGroupRow)
    page.on('click', '[data-action="copyToChildren"]', Modmin.copyToChildren)
    page.on('click', '[data-action="copyPrivilegesFrom"]', Modmin.copyPrivilegesFrom)
    page.on('click', '[data-action="addCategory"]', Modmin.addCategory)
    page.on('click', '[data-action="addSubcategory"]', Modmin.addSubcategory)
    page.on('click', '[data-action="editCategory"]', Modmin.editCategory)
    page.on('click', '[data-action="addGroup"]', Modmin.addGroup)
    page.on('click', '[data-action="deleteCategory"]', Modmin.deleteCategory)

    if (window.location.hash === '#addCategory' && cid === 0) {
      Modmin.addCategory()
    }
  }

  function emit (method, data) {
    return new Promise(function (resolve, reject) {
      socket.emit('plugins.modmin.categories.' + method, data, function (err, result) {
        if (err) return reject(err)
        resolve(result)
      })
    })
  }

  // Dialogs are not translated for us, so their text is translated before they open.
  function translate (...keys) {
    return Promise.all(keys.map(key => translator.translate('[[' + key + ']]')))
  }

  function confirm (key) {
    return translate(key).then(function ([message]) {
      return new Promise(resolve => bootbox.confirm(message, resolve))
    })
  }

  function onPrivilegeChange () {
    const checkbox = $(this)
    const row = checkbox.parents('tr')
    const state = checkbox.prop('checked')

    checkbox.prop('disabled', true)

    emit('setPrivilege', {
      cid: cid,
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

  async function searchDialog (titleKey, placeholderKey, search, onSelect) {
    const [title, placeholder] = await translate(titleKey, placeholderKey)
    const input = $('<input class="form-control" autocomplete="off">').attr('placeholder', placeholder)

    const modal = bootbox.dialog({
      title: title,
      message: input,
      onEscape: true,
    })

    modal.on('shown.bs.modal', function () {
      input.trigger('focus')

      search(input, function (ev, ui) {
        onSelect(ui.item)
        modal.modal('hide')
      })
    })
  }

  // Adds a row with every box unticked, for a user or group that has no
  // privileges here yet. Nothing is saved until a box is ticked.
  function addRow (type, id, label) {
    const table = $('#modmin .modmin-privileges[data-type="' + type + '"]')
    const existing = table.find('tbody tr').filter(function () {
      return String($(this).attr('data-member')) === String(id)
    })

    if (existing.length) {
      existing[0].scrollIntoView({ block: 'center' })
      return
    }

    const columns = (ajaxify.data.privileges[type] || {}).columns || []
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

  Modmin.addUser = function () {
    searchDialog('modmin:find_user', 'modmin:find_user_placeholder', autocomplete.user, function (item) {
      addRow('users', item.user.uid, $('<span>').text(item.user.username))
    })
  }

  Modmin.addGroupRow = function () {
    if (!((ajaxify.data.privileges.groups || {}).columns || []).length) {
      return alerts.error('[[modmin:error_no_group_privileges]]')
    }

    searchDialog('modmin:find_group', 'modmin:find_group_placeholder', autocomplete.group, function (item) {
      addRow('groups', item.group.name, $('<span>').text(item.group.name))
    })
  }

  Modmin.copyToChildren = function () {
    confirm('modmin:confirm_copy_to_children').then(function (confirmed) {
      if (!confirmed) return

      return emit('copyPrivilegesToChildren', { cid: cid }).then(function () {
        alerts.success('[[modmin:privileges_copied]]')
      })
    }).catch(alerts.error)
  }

  Modmin.copyPrivilegesFrom = function () {
    const options = ajaxify.data.categories
      .filter(category => category.cid !== cid)
      .map(category => ({ text: category.name, value: String(category.cid) }))

    if (!options.length) return alerts.error('[[modmin:error_no_other_categories]]')

    translate('modmin:copy_from_title').then(function ([title]) {
      bootbox.prompt({
        title: title,
        inputType: 'select',
        inputOptions: options,
        callback: function (fromCid) {
          if (!fromCid) return

          emit('copyPrivilegesFrom', { toCid: cid, fromCid: parseInt(fromCid, 10) }).then(function () {
            alerts.success('[[modmin:privileges_copied]]')
            ajaxify.refresh()
          }).catch(alerts.error)
        },
      })
    })
  }

  // <input type="color"> only takes #rrggbb.
  function toColorInput (color) {
    color = String(color || '')
    if (/^#[0-9a-f]{3}$/i.test(color)) return '#' + color.slice(1).split('').map(c => c + c).join('')
    if (/^#[0-9a-f]{6}$/i.test(color)) return color
    if (/^#[0-9a-f]{8}$/i.test(color)) return color.slice(0, 7)
    return ''
  }

  // Shows the category form. onSubmit gets the form's values and returns a promise;
  // the dialog stays open if that promise rejects.
  async function categoryDialog (titleKey, data, onSubmit) {
    const [title, cancel, save] = await translate(titleKey, 'modules:bootbox.cancel', 'modules:bootbox.confirm')

    const formData = Object.assign({}, data, {
      color: toColorInput(data.color) || '#000000',
      bgColor: toColorInput(data.bgColor) || '#000000',
    })

    app.parseAndTranslate('modmin/edit_category', formData, function (html) {
      // A colour the picker could not show is only saved if the user picks a new one.
      const changed = { color: !!data.isNew, bgColor: !!data.isNew }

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
              const button = modal.find('.modal-footer .btn-primary')
              if (button.prop('disabled')) return false

              const icon = modal.find('#category-icon i')
              const values = {
                name: modal.find('#category-name').val().trim(),
                description: modal.find('#category-description').val().trim(),
                icon: icon.attr('value') || '',
              }

              if (changed.color) values.color = modal.find('#category-color').val()
              if (changed.bgColor) values.bgColor = modal.find('#category-bgColor').val()

              button.prop('disabled', true)

              onSubmit({
                group: modal.find('#category-group').prop('checked'),
                userTitleEnabled: modal.find('#category-badge').prop('checked'),
                owner: (modal.find('#category-owner').val() || '').trim(),
                data: values,
              }).then(function () {
                modal.modal('hide')
              }).catch(function (err) {
                button.prop('disabled', false)
                alerts.error(err)
              })

              return false
            },
          },
        },
      })

      modal.find('#category-color, #category-bgColor').on('input change', function () {
        changed[this.id === 'category-color' ? 'color' : 'bgColor'] = true
      })

      modal.find('#category-icon').on('click', function () {
        iconSelect.init($(this).find('i'))
      })

      modal.on('shown.bs.modal', function () {
        modal.find('#category-name').trigger('focus')

        if (modal.find('#category-owner').length) autocomplete.user(modal.find('#category-owner'))
      })
    })
  }

  function newCategoryData () {
    return {
      isNew: true,
      isGroupAssigner: ajaxify.data.isGroupAssigner,
      showOwner: ajaxify.data.showOwner,
      name: '',
      description: '',
      color: '#ffffff',
      bgColor: '#4c6ef5',
      icon: 'fa-comments',
    }
  }

  Modmin.addCategory = function () {
    categoryDialog('modmin:add_category', newCategoryData(), function (values) {
      return emit('addCategory', Object.assign({ cid: 0 }, values)).then(function (result) {
        alerts.success(result.disabled ? '[[modmin:category_added_awaiting]]' : '[[modmin:category_added]]')
        ajaxify.go('modmin/category/' + result.cid)
      })
    })
  }

  Modmin.addSubcategory = function () {
    categoryDialog('modmin:new_subcategory', newCategoryData(), function (values) {
      return emit('addSubcategory', Object.assign({ cid: cid }, values)).then(function (result) {
        alerts.success('[[modmin:subcategory_added]]')
        ajaxify.go('modmin/category/' + result.cid)
      })
    })
  }

  Modmin.editCategory = function () {
    const category = ajaxify.data.category

    if (!cid || !category) return

    categoryDialog('modmin:edit_category', {
      name: category.name,
      description: category.description,
      color: category.color,
      bgColor: category.bgColor,
      icon: category.icon,
    }, function (values) {
      return emit('editCategory', { cid: cid, data: values.data }).then(function () {
        alerts.success('[[modmin:category_edited]]')
        ajaxify.refresh()
      })
    })
  }

  Modmin.addGroup = function () {
    emit('addGroup', { cid: cid }).then(function () {
      alerts.success('[[modmin:group_owned]]')
      ajaxify.refresh()
    }).catch(alerts.error)
  }

  Modmin.deleteCategory = function () {
    confirm(ajaxify.data.deletePurges ? 'modmin:confirm_deletion' : 'modmin:confirm_disable').then(function (confirmed) {
      if (!confirmed) return

      return emit('deleteCategory', { cid: cid }).then(function (result) {
        alerts.success(result.purged ? '[[modmin:category_deleted]]' : '[[modmin:category_disabled]]')
        ajaxify.go('modmin')
      })
    }).catch(alerts.error)
  }

  return Modmin
})

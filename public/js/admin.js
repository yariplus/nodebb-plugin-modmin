// Modmin settings page.
define('admin/plugins/modmin', ['settings', 'alerts'], function (settings, alerts) {
  const Admin = {}

  Admin.init = function () {
    const form = $('#modmin-settings')
    const save = $('#save')

    // NodeBB can call this twice for one page, if its link was clicked again
    // while this script was still loading.
    if (form.data('ready')) return
    form.data('ready', true)

    // Saving the form before it's filled in would turn every setting off, so
    // nothing can be changed or saved until the settings are loaded. The fields
    // are inert and not disabled, because NodeBB doesn't fill in disabled ones.
    form.prop('inert', true)
    save.prop('disabled', true)

    let loaded = false

    function load () {
      settings.load('modmin', form, function (err) {
        if (err) return alerts.error(err)

        loaded = true
        form.prop('inert', false)
        save.prop('disabled', false)
      })
    }

    load()

    // If the connection is lost before the settings arrive, they never do.
    $(window).on('action:reconnected', function onReconnect () {
      if (loaded || !$.contains(document, form[0])) return $(window).off('action:reconnected', onReconnect)
      load()
    })

    // The daily limit is the form's only text input, so pressing Enter in it
    // submits the form. That would reload the page and drop any changes.
    form.on('submit', function (ev) {
      ev.preventDefault()
      save.get(0).click()
    })

    save.on('click', function () {
      if (!form.get(0).reportValidity()) return

      settings.save('modmin', form, function (err) {
        if (err) return alerts.error(err)
        alerts.success('[[modmin:config_saved]]')
      })
    })
  }

  return Admin
})

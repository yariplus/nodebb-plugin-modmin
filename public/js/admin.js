// Modmin settings page.
define('admin/plugins/modmin', ['settings', 'alerts'], function (settings, alerts) {
  const Admin = {}

  Admin.init = function () {
    const form = $('#modmin-settings')

    settings.load('modmin', form)

    $('#save').on('click', function () {
      settings.save('modmin', form, function (err) {
        if (err) return alerts.error(err)
        alerts.success('[[modmin:config_saved]]')
      })
    })
  }

  return Admin
})

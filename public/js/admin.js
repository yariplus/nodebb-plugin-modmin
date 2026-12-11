// Modmin settings page.
define('admin/plugins/modmin', ['settings', 'alerts'], function (settings, alerts) {
  const Admin = {}

  Admin.init = function () {
    const wrapper = $('#modmin-settings')

    settings.sync('modmin', wrapper)

    $('#save').on('click', function () {
      settings.persist('modmin', wrapper, function () {
        socket.emit('admin.settings.syncModmin')
        alerts.success('[[modmin:config_saved]]')
      }, false)
    })
  }

  return Admin
})

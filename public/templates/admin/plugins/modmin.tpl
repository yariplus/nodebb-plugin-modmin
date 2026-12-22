<div class="acp-page-container">
	<!-- IMPORT admin/partials/settings/header.tpl -->

	<div class="row m-0">
		<div id="spy-container" class="col-12 px-0 mb-4" tabindex="0">
			<form role="form" id="modmin-settings" autocomplete="off">
				<p class="form-text">{{tx("modmin:config_about", modminUrl, privilegesUrl)}}</p>

				<div class="mb-4">
					<h5 class="fw-bold tracking-tight settings-header">{{tx("modmin:config_user_privileges")}}</h5>
					<p class="form-text">{{tx("modmin:config_intro")}}</p>

					<div class="row">
						{{{ each userPrivileges }}}
						<div class="col-12 col-sm-6 col-lg-4">
							<div class="form-check">
								<input id="modmin-{./privilege}" class="form-check-input" type="checkbox" name="{./privilege}">
								<label for="modmin-{./privilege}" class="form-check-label">{./label}</label>
							</div>
						</div>
						{{{ end }}}
					</div>
				</div>

				<div class="mb-4">
					<h5 class="fw-bold tracking-tight settings-header">{{tx("modmin:config_group_privileges")}}</h5>

					<div class="form-check mb-2">
						<input id="modmin-manage-groups" class="form-check-input" type="checkbox" name="manage-groups">
						<label for="modmin-manage-groups" class="form-check-label">{{tx("modmin:config_groups")}}</label>
					</div>
					<p class="form-text">{{tx("modmin:config_groups_help")}}</p>

					<div class="row">
						{{{ each groupPrivileges }}}
						<div class="col-12 col-sm-6 col-lg-4">
							<div class="form-check">
								<input id="modmin-{./privilege}" class="form-check-input" type="checkbox" name="{./privilege}">
								<label for="modmin-{./privilege}" class="form-check-label">{./label}</label>
							</div>
						</div>
						{{{ end }}}
					</div>
				</div>

				<div class="mb-4">
					<h5 class="fw-bold tracking-tight settings-header">{{tx("modmin:config_new_categories")}}</h5>

					<div class="form-check">
						<input id="modmin-give-moderate" class="form-check-input" type="checkbox" name="give-moderate">
						<label for="modmin-give-moderate" class="form-check-label">{{tx("modmin:config_give_moderate")}}</label>
					</div>
					<p class="form-text">{{tx("modmin:config_give_moderate_help")}}</p>

					<label class="form-label" for="modmin-daily-limit">{{tx("modmin:config_daily_limit")}}</label>
					<input id="modmin-daily-limit" class="form-control" type="number" min="0" step="1" name="daily-limit" placeholder="10" style="max-width: 10rem;">
					<p class="form-text">{{tx("modmin:config_daily_limit_help")}}</p>
				</div>

				<div class="mb-4">
					<h5 class="fw-bold tracking-tight settings-header">{{tx("modmin:config_deleting")}}</h5>

					<div class="form-check">
						<input id="modmin-delete-or-disable" class="form-check-input" type="checkbox" name="delete-or-disable">
						<label for="modmin-delete-or-disable" class="form-check-label">{{tx("modmin:config_delete_or_disable")}}</label>
					</div>
					<p class="form-text">{{tx("modmin:config_delete_or_disable_help")}}</p>
				</div>

				<div class="mb-4">
					<h5 class="fw-bold tracking-tight settings-header">{{tx("modmin:config_global_settings")}}</h5>
					<p class="form-text">{{tx("modmin:config_global_help")}}</p>

					<div class="form-check">
						<input id="modmin-disable-on-creation" class="form-check-input" type="checkbox" name="disable-on-creation">
						<label for="modmin-disable-on-creation" class="form-check-label">{{tx("modmin:config_disable_on_creation")}}</label>
					</div>
					<p class="form-text">{{tx("modmin:config_disable_on_creation_help")}}</p>

					<div class="form-check">
						<input id="modmin-force-group" class="form-check-input" type="checkbox" name="force-group">
						<label for="modmin-force-group" class="form-check-label">{{tx("modmin:config_force_group")}}</label>
					</div>
					<p class="form-text">{{tx("modmin:config_assigner_exempt")}}</p>

					<div class="form-check">
						<input id="modmin-force-group-title" class="form-check-input" type="checkbox" name="force-group-title">
						<label for="modmin-force-group-title" class="form-check-label">{{tx("modmin:config_force_group_title")}}</label>
					</div>
					<p class="form-text">{{tx("modmin:config_assigner_exempt")}}</p>

					<div class="form-check">
						<input id="modmin-rescind-defaults" class="form-check-input" type="checkbox" name="rescind-defaults">
						<label for="modmin-rescind-defaults" class="form-check-label">{{tx("modmin:config_rescind_defaults")}}</label>
					</div>
					<p class="form-text">{{tx("modmin:config_rescind_defaults_help")}}</p>

					<div class="form-check">
						<input id="modmin-force-owner" class="form-check-input" type="checkbox" name="force-owner">
						<label for="modmin-force-owner" class="form-check-label">{{tx("modmin:config_force_owner")}}</label>
					</div>
					<p class="form-text">{{tx("modmin:config_force_owner_help")}}</p>
				</div>
			</form>
		</div>
	</div>
</div>

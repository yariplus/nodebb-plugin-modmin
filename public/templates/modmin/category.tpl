<div id="modmin" class="d-flex flex-column gap-3" data-cid="{cid}" inert>
	<h2 class="fw-semibold tracking-tight mb-0">{{tx("modmin:title")}}</h2>

	<p class="text-secondary mb-0">{{tx("modmin:intro")}}</p>

	<div>
		<label class="form-label" for="modmin-category">{{tx("modmin:select_category")}}</label>
		<select id="modmin-category" class="form-select w-auto mw-100" autocomplete="off">
			{{{ if hasGlobal }}}
			<option value="0" {{{ if isGlobal }}}selected{{{ end }}}>{{tx("modmin:global")}}</option>
			{{{ end }}}
			{{{ each categories }}}
			<option value="{./cid}" {{{ if ./selected }}}selected{{{ end }}}>{{./level}}{{stripTags(tx(./name))}}{{{ if ./disabled }}} {{tx("modmin:disabled")}}{{{ end }}}</option>
			{{{ end }}}
		</select>
	</div>

	<div class="d-flex flex-wrap gap-2">
		{{{ if isGlobal }}}
		<button type="button" class="btn btn-primary" data-action="addCategory">
			<i class="fa fa-plus"></i> {{tx("modmin:add_category")}}
		</button>
		{{{ else }}}
		<button type="button" class="btn btn-primary" data-action="addSubcategory">
			<i class="fa fa-plus"></i> {{tx("modmin:new_subcategory")}}
		</button>

		<button type="button" class="btn btn-light border" data-action="editCategory">
			<i class="fa fa-pencil"></i> {{tx("modmin:edit_category")}}
		</button>

		{{{ if isGroupAssigner }}}
		<button type="button" class="btn btn-light border" data-action="addGroup">
			<i class="fa fa-users"></i> {{tx("modmin:become_group_owner")}}
		</button>
		{{{ end }}}

		{{{ if canDelete }}}
		<button type="button" class="btn btn-danger" data-action="deleteCategory">
			<i class="fa fa-trash"></i> {{tx("modmin:delete_category")}}
		</button>
		{{{ end }}}
		{{{ end }}}
	</div>

	{{{ if !isGlobal }}}
	<div class="privilege-table-container d-flex flex-column gap-3">
		<div>
			<h5 class="fw-semibold">{{tx("modmin:user_privileges")}}</h5>

			<div class="table-responsive">
				<table class="table table-sm align-middle text-sm modmin-privileges" data-type="users">
					<thead>
						<tr>
							<th>{{tx("modmin:user")}}</th>
							{{{ each privileges.users.columns }}}
							<th class="text-center modmin-privilege">{./label}</th>
							{{{ end }}}
						</tr>
					</thead>
					<tbody>
						{{{ each privileges.users.rows }}}
						<tr data-member="{./id}">
							<td class="modmin-member">
								{{buildAvatar(privileges.users.rows, "24px", true)}}
								{./name}
								{{{ if ./banned }}}<i class="fa fa-gavel text-danger"></i>{{{ end }}}
							</td>
							{{{ each ./states }}}
							<td class="text-center">
								<input type="checkbox" class="form-check-input" autocomplete="off" aria-label="{./member}: {./label}" data-privilege="{./privilege}" {{{ if ./state }}}checked{{{ end }}}>
							</td>
							{{{ end }}}
						</tr>
						{{{ end }}}
					</tbody>
				</table>
			</div>

			<button type="button" class="btn btn-sm btn-light border" data-action="addUser">
				<i class="fa fa-user"></i> {{tx("modmin:add_user")}}
			</button>
		</div>

		{{{ if canManageGroups }}}
		<div>
			<h5 class="fw-semibold">{{tx("modmin:group_privileges")}}</h5>

			<div class="table-responsive">
				<table class="table table-sm align-middle text-sm modmin-privileges" data-type="groups">
					<thead>
						<tr>
							<th>{{tx("modmin:group")}}</th>
							{{{ each privileges.groups.columns }}}
							<th class="text-center modmin-privilege">{./label}</th>
							{{{ end }}}
						</tr>
					</thead>
					<tbody>
						{{{ each privileges.groups.rows }}}
						<tr data-member="{./id}">
							<td class="modmin-member">
								{{{ if ./isPrivate }}}<i class="fa fa-fw fa-lock text-muted"></i>{{{ else }}}<i class="fa fa-fw"></i>{{{ end }}}
								{./name}
								{{{ if ./locked }}}<span class="text-muted">{{tx("modmin:admins_only")}}</span>{{{ end }}}
							</td>
							{{{ each ./states }}}
							<td class="text-center">
								<input type="checkbox" class="form-check-input" autocomplete="off" aria-label="{./member}: {./label}" data-privilege="{./privilege}" {{{ if ./state }}}checked{{{ end }}} {{{ if ./locked }}}disabled{{{ end }}}>
							</td>
							{{{ end }}}
						</tr>
						{{{ end }}}
					</tbody>
				</table>
			</div>

			<p class="form-text">{{tx("modmin:inherit")}}</p>

			<button type="button" class="btn btn-sm btn-light border" data-action="addGroupRow">
				<i class="fa fa-users"></i> {{tx("modmin:add_group")}}
			</button>
		</div>
		{{{ end }}}

		<div class="d-flex flex-wrap gap-2">
			<button type="button" class="btn btn-sm btn-light border" data-action="copyPrivilegesFrom">
				<i class="fa fa-copy"></i> {{tx("modmin:copy_from")}}
			</button>
			{{{ if hasChildren }}}
			<button type="button" class="btn btn-sm btn-light border" data-action="copyToChildren">
				<i class="fa fa-copy"></i> {{tx("modmin:copy_to_children")}}
			</button>
			{{{ end }}}
		</div>
	</div>
	{{{ end }}}
</div>

<form id="modmin-category-form">
	<div class="row">
		<div class="col-sm-6 col-12 mb-3">
			<label class="form-label" for="category-name">{{tx("modmin:category_name")}}</label>
			<input id="category-name" type="text" class="form-control">
		</div>
		<div class="col-sm-6 col-12 mb-3">
			<label class="form-label" for="category-description">{{tx("modmin:category_description")}}</label>
			<textarea id="category-description" class="form-control" rows="2"></textarea>
		</div>
		<div class="col-sm-4 col-12 mb-3">
			<label class="form-label" for="category-bgColor">{{tx("modmin:category_bg_color")}}</label>
			<input id="category-bgColor" type="color" class="form-control form-control-color w-100" value="{bgColor}">
		</div>
		<div class="col-sm-4 col-12 mb-3">
			<label class="form-label" for="category-color">{{tx("modmin:category_text_color")}}</label>
			<input id="category-color" type="color" class="form-control form-control-color w-100" value="{color}">
		</div>
		<div class="col-sm-4 col-12 mb-3">
			<label class="form-label" for="category-icon">{{tx("modmin:category_icon")}}</label>
			<button id="category-icon" type="button" class="btn btn-light border">
				<i class="fa fa-fw {icon}" value="{icon}"></i>
			</button>
		</div>
		{{{ if isNew }}}
		{{{ if isGroupAssigner }}}
		<div class="col-12 mb-3">
			<div class="form-check">
				<input id="category-group" class="form-check-input" type="checkbox" checked>
				<label class="form-check-label" for="category-group">{{tx("modmin:assign_group")}}</label>
			</div>
			<p class="form-text mb-2">
				{{{ if isSubcategory }}}
				{{tx("modmin:assign_group_help_subcategory")}}
				{{{ else }}}
				{{{ if closesWithGroup }}}{{tx("modmin:assign_group_help_closed")}}{{{ else }}}{{tx("modmin:assign_group_help")}}{{{ end }}}
				{{{ end }}}
			</p>
			<div class="form-check">
				<input id="category-badge" class="form-check-input" type="checkbox" checked>
				<label class="form-check-label" for="category-badge">{{tx("modmin:show_badge")}}</label>
			</div>
		</div>
		{{{ end }}}
		{{{ if showOwner }}}
		<div class="col-12 mb-3">
			<label class="form-label" for="category-owner">{{tx("modmin:assign_owner")}}</label>
			<input id="category-owner" type="text" class="form-control" autocomplete="off">
			<p class="form-text">{{tx("modmin:assign_owner_help")}}</p>
		</div>
		{{{ end }}}
		{{{ end }}}
	</div>
</form>

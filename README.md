# NodeBB Plugin Modmin

Lets chosen users manage their own categories without making them administrators. A manager can change who has which privileges in a category, edit its name and look, and create subcategories, all from a page on the forum at `/modmin`.

This project was created thanks to support from [Linksjugend ['solid] Hamburg](https://linksjugend-hamburg.de/), represented by Artur Leier and Tom R.

## Requirements

NodeBB 4.14 or later. For NodeBB 1.x use version 1.3.x of this plugin.

## Setting up

1. Install and activate the plugin, then rebuild and restart NodeBB.
2. In the admin panel, open **Manage → Privileges**, pick a category, and give a user or group the **Manage Category** privilege. It is under the "Moderation" filter of the privilege table.
3. That user can now open `/modmin` and manage the category.
4. In **Plugins → Modmin**, choose what managers are allowed to change.

## The three privileges

The plugin adds these privileges, both per category and globally:

| Privilege | Per category | Global |
|---|---|---|
| Manage Category | Open the modmin page for the category, edit it, change its privileges and create subcategories. | Create top-level categories. |
| Assign Groups | Create a group for a new subcategory, and become an owner of the category's group. | Choose whether a new top-level category gets a group, and who owns it. |
| Delete Category | Delete or disable the category. | No effect. |

Assign Groups can only be given by an administrator.

## What a manager can change

A manager can always give and take the **Manage Category** privilege for users in their category. They cannot take away their own Manage Category privilege, or that of the only group that gives it to them.

Everything else is off until an administrator turns it on in **Plugins → Modmin**:

- Each other user privilege, one by one, including **Moderate**.
- Group privileges as a whole, and then each group privilege one by one.

Even then, only administrators can change the privileges of the administrators, global-moderators and banned-users groups, so a manager can't hide a category from the forum's staff or let banned users post in it. Managers also can't give privileges to banned users, and a banned manager can't manage anything until the ban ends.

A manager can edit a category's name, description, colours and icon. They cannot move it, change its order or enable it again once it is disabled. They cannot create subcategories in a disabled category.

Names can be up to 255 characters and descriptions up to 1,000. Colours must be hex codes, and the icon must come from the icon picker. Names can't contain double square brackets or look like a translation key such as `global:home`, and descriptions can't contain double square brackets. NodeBB would show the translated text instead, and some of those texts contain links. Administrators can still use translation keys in the admin panel.

When a manager creates a category, they and the owner they pick get Manage Category and Delete Category in it, and Moderate too if **Make creators and owners moderators of their new categories** is on. That setting is off by default, because a moderator of any category is a privileged user on the whole forum. A new subcategory starts with its parent's privileges.

Users can create at most 10 categories and subcategories a day on the modmin page. Administrators can change that number, or turn the limit off, under **Plugins → Modmin**. Administrators and global moderators have no limit.

Copying privileges to subcategories, or from another category the manager also manages, only copies the privileges the manager could change by hand.

## Category groups

A category can be created together with a group of the same name. The group gets the normal member privileges in the category. For subcategories, and for top-level categories when the matching setting is on, every privilege is taken away from registered-users, guests, spiders and fediverse.

Renaming the category renames its group, and the other way round. The group's badge follows the category's name until someone changes the badge. A manager can only rename a category that has a group to a name the group can take: not one that's in use, contains a slash or colon, or is only a number or only symbols. If an administrator renames it in the admin panel to a name that is already used or isn't a valid group name, the category is renamed and the group keeps its old name.

NodeBB 4 does not allow a group to share a name with a category that already exists. The group therefore has to be created with the category. **Become Group Owner** makes you an owner of a category's existing group. If the category has none, it can only create one when the category has been renamed since it was made, or after an administrator changes its handle. Everyone else keeps the access they have.

A new group can't take the name of a deleted group that the forum's settings or a public chat room still list, because it would get what the old one had.

## Letting every user run their own categories

To let any registered user start a category and run it, much like a subreddit:

1. In **Manage → Privileges**, open the global privileges and give **registered-users** the **Manage Category** privilege. Every registered user can then create top-level categories from `/modmin`.
2. In **Plugins → Modmin**, under **Creating top-level categories**, turn on **Always create a group for the category**. Each new category then gets a group of the same name, owned by its creator, and the creator manages the category.
3. To make each category belong to its group, also turn on **Close categories that have a group to everyone else**. Only the group's members then have the usual member privileges in it. Leave it off for categories everyone can read and post in.
4. Turn on **Don't let the creator choose another owner** so the creator always owns what they make.
5. To review new categories before they are visible, turn on **Disable new categories and notify the administrators**.

Creators can then add members to their group, make other users managers, and create subcategories, all without being administrators. Give the global **Assign Groups** privilege only to trusted users: it lets them skip these settings.

## Settings

Under **Plugins → Modmin**:

- **User and group privileges managers can change**: see above.
- **Make creators and owners moderators of their new categories**: see above.
- **Most categories a user can create in a day**: see above. Leave it empty for 10, or set it to 0 for no limit.
- **Delete categories instead of disabling them**: with this off, Delete Category only disables the category and its subcategories, and removes them from the manager's list. If the manager has Manage Category through a group, they are back on the list once an administrator enables them again. The manager needs Delete Category in every one of those subcategories. With it on, a category can only be deleted once it has no subcategories. Topics that were only crossposted into it are taken out of it first, so they stay in their own categories.
- **Creating top-level categories**: for users with the global Manage Category privilege, new categories can start disabled until an administrator approves them, always get a group, and so on. Administrators and users with the global Assign Groups privilege are not bound by most of these; the page says which.

## Upgrading from 2.0.0 or earlier

The settings are moved to a new format the first time NodeBB starts with this version. Managers can no longer give Moderate unless it is ticked under **Plugins → Modmin**, and new categories no longer make their creators moderators unless that setting is on.

The first start also repairs what older versions left behind. Categories that were closed to everyone but their group are closed to the fediverse group too, which 2.0.0 left out. Categories that 1.3 linked to a group that isn't theirs are unlinked from it.

Groups that can create topics in their category can also crosspost topics into it now, which 2.0.0 left out as well. 3.0.0 didn't repair this. If your forum has already run 3.0.0, tick **Cross-post Topics** for those groups yourself.

## Translations

English, German and Polish.

# NodeBB Plugin Modmin

Lets chosen users manage their own categories without making them administrators. A manager can change who has which privileges in a category, edit its name and look, and create subcategories, all from a page on the forum at `/modmin`.

This project was created thanks to support from [Linksjugend ['solid] Hamburg](https://linksjugend-hamburg.de/), represented by Artur Leier and Tom R.

## Requirements

NodeBB 4.0 or later. For NodeBB 1.x use version 1.3.x of this plugin.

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

A manager can always give and take the **Moderate** and **Manage Category** privileges for users in their category. They cannot take away their own Manage Category privilege.

Everything else is off until an administrator turns it on in **Plugins → Modmin**:

- Each other user privilege, one by one.
- Group privileges as a whole, and then each group privilege one by one.

A manager can edit a category's name, description, colours and icon. They cannot move it, change its order or enable it again once it is disabled.

When a manager creates a category, they and the owner they pick get Manage Category, Moderate and Delete Category in it. A new subcategory starts with its parent's privileges.

Copying privileges to subcategories, or from another category the manager also manages, only copies the privileges the manager could change by hand.

## Category groups

A category can be created together with a group of the same name. The group gets the normal member privileges in the category. For subcategories, and for top-level categories when the matching setting is on, those privileges are taken away from everyone else.

Renaming the category renames its group, and the other way round. If the new name is already used by another group, the category is renamed and the group keeps its old name.

NodeBB 4 does not allow a group to share a name with a category that already exists. The group therefore has to be created with the category. **Become Group Owner** makes you an owner of a category's existing group, but it cannot create a group for a category that has none unless an administrator first changes the category's handle.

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
- **Delete categories instead of disabling them**: with this off, Delete Category only disables the category and removes it from the manager's list.
- **Creating top-level categories**: for users with the global Manage Category privilege, new categories can start disabled until an administrator approves them, always get a group, and so on. Administrators and users with the global Assign Groups privilege are not bound by most of these; the page says which.

## Translations

English, with partial German and Polish translations. Strings that are not translated fall back to English.

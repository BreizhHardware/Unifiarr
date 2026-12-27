# TRaSH Guides profiles

**Settings → TRaSH Guides** imports the quality profiles of the
[TRaSH Guides](https://github.com/TRaSH-Guides/Guides) into Sonarr and Radarr, one
instance at a time. Unifiarr downloads the guides from GitHub and keeps them for
six hours.

## Preview, then apply

**Preview** shows what applying a profile would create or change: its settings, its
custom formats and their scores. Nothing is written until you select **Apply**.

In the preview you can:

- add or remove the formats of the groups that suit the profile (the recommended
  ones are already selected);
- change a score. Your scores are kept for the next synchronisations; clear the
  field to follow the guides again;
- apply the quality sizes of the guides;
- apply a naming format of the guides.

Quality sizes and naming apply to the whole instance, not to one profile.

Something that already exists with the same name, but that Unifiarr did not create,
is only overwritten after you confirm it by name.

A profile marked **Update available** has changed in the guides since you applied
it. Nothing is synchronised on its own: preview it and apply it again.

## Restoring

Before writing, Unifiarr saves what it is about to replace. **Restore** undoes the
last application on the instance, and can be repeated to go further back. What the
application had created is deleted; a profile already used by series or movies
cannot be deleted until you give them another one.

## Other tools

Do not use Recyclarr, Profilarr or a similar tool on the same instance: each would
overwrite what the other wrote.

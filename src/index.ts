import { debug, getInput, info, setFailed, setOutput, warning } from '@actions/core';
import { default as axios } from 'axios';
import { parse } from 'http-link-header';
import type { Project } from './type/project.js';
import type { Release } from './type/release.js';


async function run(): Promise<void> {
  let totalDeletedReleases = 0;
  try {
    const releasesToKeep = parseInt(getInput('keep'), 10);
    const organization = getInput('organization', { required: true, trimWhitespace: true });
    const projectSlugOrId = getInput('project', { required: true, trimWhitespace: true });
    const token = getInput('token', { required: true });
    const dryRun =
      getInput('dry_run', { required: false, trimWhitespace: true })?.toLowerCase() === 'true';

    debug(`releasesToKeep: ${ releasesToKeep }`);
    debug(`organization: ${ organization }`);
    debug(`project: ${ projectSlugOrId }`);
    debug(`dryRun: ${ dryRun }`);

    const project = await getProject(organization, projectSlugOrId, token);
    info(`Managing releases for project: ${ project.slug } (${ project.id })`);

    let releases = await getReleases(organization, token);
    // Filter releases for the specific project
    releases = releases.filter(r => r.projects.some(p => p.slug === project.slug));
    info(`Found releases: ${ releases.length }`);
    // Sort releases by dateCreated descending
    releases = releases.sort((a, b) => a.dateCreated.localeCompare(b.dateCreated)).reverse();

    const releaseToDelete = releases.slice(releasesToKeep);
    debug(`Releases to delete: ${ releaseToDelete.length }`);

    for (const release of releaseToDelete) {
      const success = dryRun || (await deleteReleases(organization, token, release.version));
      if (success) {
        debug(`Deleted release: [${ release.dateCreated }] ${ release.version }`);
        totalDeletedReleases++;
      }
    }

    info(`Deleted ${ totalDeletedReleases } releases`);
    setOutput('count', totalDeletedReleases);
  } catch (error) {
    info(`Deleted ${ totalDeletedReleases } releases`);
    setFailed(error as Error);
  }
}

async function deleteReleases(orgSlug: string, token: string, version: string): Promise<boolean> {
  const uri = `https://sentry.io/api/0/organizations/${ orgSlug }/releases/${ version }/`;
  try {
    await axios.delete(uri, {
      headers: {
        Authorization: `Bearer ${ token }`,
      },
    });
    return true;
  } catch (e) {
    warning('Could not delete release ' + version + ': ' + (e as any).response.data.detail);
    return false;
  }
}

async function getReleases(orgSlug: string, token: string): Promise<Release[]> {
  const releases: Release[] = [];
  let uri = `https://sentry.io/api/0/organizations/${ orgSlug }/releases/`;
  for (let i = 0; i < 100000; i++) {
    const result = await axios.get(uri, {
      headers: {
        Authorization: `Bearer ${ token }`,
      },
    });
    const linkHeader = parse(result.headers.link);
    releases.push(...result.data);
    const hasNext = linkHeader.get('rel', 'next').some(link => link.results === 'true');
    if (!hasNext) {
      break;
    }
    uri = linkHeader.get('rel', 'next')[0].uri;
  }
  return releases;
}

async function getProject(
  organization: string,
  projectIdOrSlug: string,
  token: string,
): Promise<Project> {
  let uri = `https://sentry.io/api/0/projects/${ organization }/${ projectIdOrSlug }/`;
  const result = await axios.get(uri, {
    headers: {
      Authorization: `Bearer ${ token }`,
    },
  });
  return result.data;
}

void run();

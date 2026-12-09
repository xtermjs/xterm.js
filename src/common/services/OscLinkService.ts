/**
 * Copyright (c) 2022 The xterm.js authors. All rights reserved.
 * @license MIT
 */
import { IBufferService, IOscLinkService } from './Services';
import { IOscLinkData } from '../Types';
import { IBufferLine, IMarker } from '../buffer/Types';
import { BgFlags } from '../buffer/Constants';

export class OscLinkService implements IOscLinkService {
  public serviceBrand: any;

  private _nextId = 1;

  /**
   * A map of the link key to link entry. This is used to add additional lines to links with ids.
   */
  private _entriesWithId: Map<string, IOscLinkEntryWithId> = new Map();

  /**
   * A map of the link id to the link entry. The "link id" (number) which is the numberic
   * representation of a unique link should not be confused with "id" (string) which comes in with
   * `id=` in the OSC link's properties.
   */
  private _dataByLinkId: Map<number, IOscLinkEntryNoId | IOscLinkEntryWithId> = new Map();

  /**
   * A map of a marker to the link entry it keeps alive, used to find the entries
   * of the active buffer's markers.
   */
  private _entryByMarker: Map<IMarker, IOscLinkEntryNoId | IOscLinkEntryWithId> = new Map();

  constructor(
    @IBufferService private readonly _bufferService: IBufferService
  ) {
  }

  public registerLink(data: IOscLinkData): number {
    const buffer = this._bufferService.buffer;

    // Links with no id will only ever be registered a single time
    if (data.id === undefined) {
      const marker = buffer.addMarker(buffer.ybase + buffer.y);
      const entry: IOscLinkEntryNoId = {
        data,
        id: this._nextId++,
        lines: [marker]
      };
      marker.onDispose(() => this._removeMarkerFromLink(entry, marker));
      this._entryByMarker.set(marker, entry);
      this._dataByLinkId.set(entry.id, entry);
      return entry.id;
    }

    // Add the line to the link if it already exists
    const castData = data as Required<IOscLinkData>;
    const key = this._getEntryIdKey(castData);
    const match = this._entriesWithId.get(key);
    if (match) {
      this.addLineToLink(match.id, buffer.ybase + buffer.y);
      return match.id;
    }

    // Create the link
    const marker = buffer.addMarker(buffer.ybase + buffer.y);
    const entry: IOscLinkEntryWithId = {
      id: this._nextId++,
      key: this._getEntryIdKey(castData),
      data: castData,
      lines: [marker]
    };
    marker.onDispose(() => this._removeMarkerFromLink(entry, marker));
    this._entryByMarker.set(marker, entry);
    this._entriesWithId.set(entry.key, entry);
    this._dataByLinkId.set(entry.id, entry);
    return entry.id;
  }

  public addLineToLink(linkId: number, y: number): void {
    const entry = this._dataByLinkId.get(linkId);
    if (!entry) {
      return;
    }
    if (entry.lines.every(e => e.line !== y)) {
      const marker = this._bufferService.buffer.addMarker(y);
      entry.lines.push(marker);
      marker.onDispose(() => this._removeMarkerFromLink(entry, marker));
      this._entryByMarker.set(marker, entry);
    }
  }

  public getLinkData(linkId: number): IOscLinkData | undefined {
    return this._dataByLinkId.get(linkId)?.data;
  }

  /**
   * Releases the markers of links that no longer have a cell referring to them
   * on their line. A marker is otherwise kept until its line is trimmed from
   * the buffer, which never happens on the alternate screen, so a link that was
   * overwritten or erased would stay reachable for the lifetime of the screen.
   * @param activeLinkId A link that is still current and must be kept, even if
   * no cell refers to it yet.
   */
  public releaseUnusedMarkers(activeLinkId?: number): void {
    const buffer = this._bufferService.buffer;
    // Only the markers of the active buffer can be matched against its lines.
    if (buffer.markers.length === 0) {
      return;
    }
    // Only the viewport can still change, lines above it are immutable until trimmed.
    const viewportStart = buffer.ybase;
    const viewportEnd = buffer.ybase + this._bufferService.rows;
    const urlIdsByLine = new Map<number, Set<number>>();
    // Iterate backwards since disposing a marker removes it from `buffer.markers`.
    for (let i = buffer.markers.length - 1; i >= 0; i--) {
      const marker = buffer.markers[i];
      const entry = this._entryByMarker.get(marker);
      if (!entry || entry.id === activeLinkId) {
        continue;
      }
      if (marker.line < viewportStart || marker.line >= viewportEnd) {
        continue;
      }
      let urlIds = urlIdsByLine.get(marker.line);
      if (!urlIds) {
        urlIds = getUrlIdsInLine(buffer.lines.get(marker.line));
        urlIdsByLine.set(marker.line, urlIds);
      }
      if (!urlIds.has(entry.id)) {
        marker.dispose();
      }
    }
  }

  private _getEntryIdKey(linkData: Required<IOscLinkData>): string {
    return `${linkData.id};;${linkData.uri}`;
  }

  private _removeMarkerFromLink(entry: IOscLinkEntryNoId | IOscLinkEntryWithId, marker: IMarker): void {
    this._entryByMarker.delete(marker);
    const index = entry.lines.indexOf(marker);
    if (index === -1) {
      return;
    }
    entry.lines.splice(index, 1);
    if (entry.lines.length === 0) {
      if (entry.data.id !== undefined) {
        this._entriesWithId.delete((entry as IOscLinkEntryWithId).key);
      }
      this._dataByLinkId.delete(entry.id);
    }
  }
}

interface IOscLinkEntry<T extends IOscLinkData> {
  data: T;
  id: number;
  lines: IMarker[];
}

interface IOscLinkEntryNoId extends IOscLinkEntry<IOscLinkData> {
}

interface IOscLinkEntryWithId extends IOscLinkEntry<Required<IOscLinkData>> {
  key: string;
}

/** Collects the link IDs that cells of `line` still refer to. */
function getUrlIdsInLine(line: IBufferLine | undefined): Set<number> {
  const urlIds = new Set<number>();
  if (!line) {
    return urlIds;
  }
  for (let x = 0; x < line.length; x++) {
    if (line.getBg(x) & BgFlags.HAS_EXTENDED) {
      const urlId = line.getExtended(x).urlId;
      if (urlId) {
        urlIds.add(urlId);
      }
    }
  }
  return urlIds;
}

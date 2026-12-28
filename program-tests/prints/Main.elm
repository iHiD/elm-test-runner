module Main exposing (main)

import Debug exposing (log)
import Maze exposing (..)


main : Solution ()
main =
    program solution


solution : Action ()
solution =
    Debug.log "building" canMove
        |> andThen
            (\free ->
                if log "free" free then
                    move

                else
                    turnLeft
            )

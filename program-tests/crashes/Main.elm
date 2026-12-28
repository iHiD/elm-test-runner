module Main exposing (main)

import Maze exposing (..)


main : Solution ()
main =
    program solution


steps : Int -> Int
steps free =
    if free == 0 then
        Debug.todo "no way out"

    else
        free


solution : Action ()
solution =
    canMove
        |> andThen (\free -> repeatMoves (steps 0))


repeatMoves : Int -> Action ()
repeatMoves count =
    move
